package com.cotg.securebridge

import com.itsaky.androidide.plugins.extensions.UIExtension
import com.itsaky.androidide.plugins.extensions.TabItem
import com.itsaky.androidide.plugins.PluginContext
import com.itsaky.androidide.plugins.extensions.IProject
import com.itsaky.androidide.plugins.services.IdeEditorService
import com.itsaky.androidide.plugins.services.IdeProjectService
import com.itsaky.androidide.plugins.services.ProjectLifecycleListener
import java.io.File

/**
 * CodeOnTheGo entry point.
 *
 * Observes project lifecycle and owns a bounded read-only service for files
 * already open in the editor. It does not scan arbitrary directories, modify
 * project content, or run commands. When activated, its separate bridge worker
 * polls the configured Worker endpoint only while the plugin remains active.
 */
class BridgePlugin : UIExtension {
    @Volatile
    private var pluginContext: PluginContext? = null

    private var projectService: IdeProjectService? = null
    private var editorService: IdeEditorService? = null
    private var lifecycleListener: ProjectLifecycleListener? = null
    private var projectReadService: ProjectReadService? = null
    private var workerBridge: PluginWorkerBridge? = null

    override fun initialize(context: PluginContext): Boolean {
        pluginContext = context
        projectService = context.services.get(IdeProjectService::class.java)
        editorService = context.services.get(IdeEditorService::class.java)

        if (projectService != null && editorService != null) {
            projectReadService = ProjectReadService(
                projectProvider = { projectService?.getCurrentProject() },
                editorService = editorService!!
            )
        }

        workerBridge = PluginWorkerBridge(
            context = context.androidContext.applicationContext,
            pluginId = context.pluginId,
            logger = context.logger,
            readService = { projectReadService }
        )

        context.logger.info(
            "Initialized; projectService=${projectService != null}, " +
                "editorService=${editorService != null}, " +
                "readService=${projectReadService != null}, " +
                "workerBridge=${workerBridge != null}"
        )
        return true
    }

    override fun activate(): Boolean {
        val context = pluginContext ?: return false
        val projects = projectService
        if (projects == null || editorService == null || projectReadService == null) {
            context.logger.warn(
                "Required IDE services are unavailable; activation and Worker polling were not started."
            )
            return false
        }

        return try {
            val listener = object : ProjectLifecycleListener {
                override fun onProjectOpened(projectDir: File) {
                    context.logger.info("Project opened: ${safeProjectPath(projectDir)}")
                    logCurrentProject()
                }

                override fun onProjectClosed(projectDir: File) {
                    context.logger.info("Project closed: ${safeProjectPath(projectDir)}")
                }
            }
            projects.addProjectLifecycleListener(listener)
            lifecycleListener = listener
            context.logger.info("Activated. Read-only project lifecycle monitoring is ready.")
            logCurrentProject()
            logOpenFileCount()
            workerBridge?.start()
            true
        } catch (error: SecurityException) {
            context.logger.error("Activation denied by IDE permission checks.", error)
            false
        } catch (error: Exception) {
            context.logger.error("Could not activate project monitoring.", error)
            false
        }
    }

    override fun deactivate(): Boolean {
        workerBridge?.stop()
        val context = pluginContext
        val listener = lifecycleListener
        if (listener != null) {
            try {
                projectService?.removeProjectLifecycleListener(listener)
            } catch (error: Exception) {
                context?.logger?.warn("Could not unregister project listener cleanly.", error)
            }
        }
        lifecycleListener = null
        context?.logger?.info("Deactivated.")
        return true
    }

    override fun dispose() {
        deactivate()
        pluginContext?.logger?.info("Disposing plugin resources.")
        workerBridge = null
        projectReadService = null
        projectService = null
        editorService = null
        pluginContext = null
    }

    override fun getEditorTabs(): List<TabItem> = listOf(
        TabItem(
            id = "cotg_secure_bridge_settings",
            title = "Secure Bridge",
            fragmentFactory = {
                BridgeSettingsFragment().apply {
                    onPairRequested = { dialogContext ->
                        workerBridge?.showPairingDialog(dialogContext)
                    }
                }
            },
            order = 90
        )
    )

    private fun logCurrentProject() {
        val context = pluginContext ?: return
        try {
            val project: IProject = projectService?.getCurrentProject() ?: run {
                context.logger.info("No active project is currently available.")
                return
            }
            val root = safeProjectPath(project.rootDir)
            val moduleNames = project.getModules().take(50).joinToString(", ") { it.name }
            context.logger.info(
                "Active project: name=${project.name}, type=${project.type}, " +
                    "root=$root, modules=[$moduleNames]"
            )
        } catch (error: SecurityException) {
            context.logger.error("Project metadata access denied.", error)
        } catch (error: Exception) {
            context.logger.warn("Could not read active project metadata.", error)
        }
    }

    private fun logOpenFileCount() {
        val context = pluginContext ?: return
        try {
            val files = projectReadService?.listOpenFiles().orEmpty()
            context.logger.info("Read-only file index ready; eligible open files=${files.size}.")
        } catch (error: Exception) {
            context.logger.warn("Could not enumerate eligible open editor files.", error)
        }
    }

    private fun safeProjectPath(path: File): String =
        runCatching { path.canonicalPath }.getOrElse { path.absolutePath }
}
