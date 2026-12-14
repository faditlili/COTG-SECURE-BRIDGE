package com.cotg.securebridge

import com.itsaky.androidide.plugins.IPlugin
import com.itsaky.androidide.plugins.PluginContext
import com.itsaky.androidide.plugins.services.IdeBuildService
import com.itsaky.androidide.plugins.services.IdeEditorService
import com.itsaky.androidide.plugins.services.IdeProjectService

/**
 * CodeOnTheGo entry point.
 *
 * This first integration milestone only binds to documented IDE services.
 * It deliberately does not start background polling, read project files,
 * or execute Gradle tasks until the transport and authorization flow is
 * migrated to the plugin lifecycle.
 */
class BridgePlugin : IPlugin {
    @Volatile
    private var pluginContext: PluginContext? = null

    private var projectService: IdeProjectService? = null
    private var editorService: IdeEditorService? = null
    private var buildService: IdeBuildService? = null

    override fun initialize(context: PluginContext): Boolean {
        pluginContext = context
        projectService = context.services.get(IdeProjectService::class.java)
        editorService = context.services.get(IdeEditorService::class.java)
        buildService = context.services.get(IdeBuildService::class.java)

        context.logger.info(
            "Initialized; projectService=${projectService != null}, " +
                "editorService=${editorService != null}, buildService=${buildService != null}"
        )
        return true
    }

    override fun activate(): Boolean {
        val context = pluginContext ?: return false
        context.logger.info("Activated. Read-only IDE integration is ready.")
        return true
    }

    override fun deactivate(): Boolean {
        pluginContext?.logger?.info("Deactivated.")
        return true
    }

    override fun dispose() {
        pluginContext?.logger?.info("Disposing plugin resources.")
        projectService = null
        editorService = null
        buildService = null
        pluginContext = null
    }
}
