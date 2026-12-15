package com.cotg.securebridge

import com.itsaky.androidide.plugins.extensions.IProject
import com.itsaky.androidide.plugins.services.IdeEditorService
import java.io.File
import java.nio.charset.StandardCharsets

/**
 * Read-only access to files already opened in CodeOnTheGo's editor.
 *
 * This deliberately does not walk the filesystem or read arbitrary paths.
 * The IDE editor service is the only content source.
 */
class ProjectReadService(
    private val projectProvider: () -> IProject?,
    private val editorService: IdeEditorService,
) {
    data class OpenFileInfo(
        val path: String,
        val name: String,
        val modified: Boolean,
    )

    data class ReadFileResult(
        val path: String,
        val content: String,
        val bytes: Int,
    )

    fun listOpenFiles(): List<OpenFileInfo> {
        val root = projectRoot() ?: return emptyList()
        return editorService.getOpenFiles()
            .asSequence()
            .mapNotNull { file -> safeRelativePath(root, file)?.let { relative ->
                OpenFileInfo(relative, file.name, editorService.isFileModified(file))
            } }
            .take(MAX_OPEN_FILES)
            .toList()
    }

    fun validateDirectoryPath(relativePath: String) {
        require(relativePath.isEmpty() || isValidRequestedPath(relativePath)) { "unsafe_path" }
    }

    fun readOpenFile(relativePath: String): ReadFileResult {
        require(isValidRequestedPath(relativePath)) { "unsafe_path" }
        val root = projectRoot() ?: error("no_active_project")
        val target = File(root, relativePath)
        val safePath = safeRelativePath(root, target) ?: error("file_not_open_or_path_blocked")
        val openFile = editorService.getOpenFiles().firstOrNull {
            safeRelativePath(root, it) == safePath
        } ?: error("file_not_open")
        require(isAllowedName(openFile.name)) { "sensitive_file_blocked" }

        val content = editorService.getFileContent(openFile) ?: error("file_content_unavailable")
        val byteCount = content.toByteArray(StandardCharsets.UTF_8).size
        require(byteCount <= MAX_FILE_BYTES) { "file_exceeds_read_limit" }
        require(!containsSensitiveMaterial(content)) { "sensitive_content_blocked" }

        return ReadFileResult(safePath, content, byteCount)
    }

    private fun projectRoot(): File? =
        runCatching { projectProvider()?.rootDir?.canonicalFile }.getOrNull()

    private fun safeRelativePath(root: File, candidate: File): String? {
        val canonicalRoot = runCatching { root.canonicalFile }.getOrNull() ?: return null
        val canonicalFile = runCatching { candidate.canonicalFile }.getOrNull() ?: return null
        if (canonicalFile == canonicalRoot || !canonicalFile.toPath().startsWith(canonicalRoot.toPath())) return null

        val relative = canonicalRoot.toPath().relativize(canonicalFile.toPath()).toString()
            .replace(File.separatorChar, '/')
        if (relative.isBlank() || relative.length > MAX_PATH_LENGTH) return null
        val segments = relative.split('/')
        if (segments.any { segment ->
                segment.isBlank() || segment == "." || segment == ".." ||
                    segment.startsWith(".") || RESERVED_SEGMENTS.contains(segment.lowercase()) ||
                    !isAllowedName(segment)
            }) return null
        return relative
    }

    private fun containsSensitiveMaterial(content: String): Boolean =
        SENSITIVE_CONTENT_PATTERNS.any { it.containsMatchIn(content) }

    companion object {
        private fun isAllowedName(name: String): Boolean {
            if (name.contains(':') || name.any { it.code < 0x20 || it.code == 0x7f }) return false
            val lower = name.lowercase()
            if (SENSITIVE_EXACT_NAMES.contains(lower)) return false
            if (SENSITIVE_EXTENSIONS.containsMatchIn(lower)) return false
            if (SENSITIVE_NAME_PATTERN.containsMatchIn(lower)) return false
            return true
        }

        const val MAX_FILE_BYTES = 16 * 1024
        const val MAX_OPEN_FILES = 100
        const val MAX_PATH_LENGTH = 512

        private fun isValidRequestedPath(path: String): Boolean {
            if (path.isBlank() || path.length > MAX_PATH_LENGTH) return false
            if (path.startsWith("/") || path.contains('\\') ||
                path.contains('\u0000') || path.contains(':')) return false
            val segments = path.split('/')
            return segments.all { segment ->
                segment.isNotBlank() && segment != "." && segment != ".." &&
                    !segment.startsWith(".") &&
                    !RESERVED_SEGMENTS.contains(segment.lowercase()) &&
                    isAllowedName(segment)
            }
        }

        private val RESERVED_SEGMENTS = setOf(
            "build", "out", "target", "node_modules", "secrets", "secret",
            "credentials", "credential", ".git", ".gradle", ".idea", ".ssh",
            ".aws", ".azure", ".gnupg", ".wrangler", ".terraform"
        )
        private val SENSITIVE_EXACT_NAMES = setOf(
            ".npmrc", ".pypirc", ".netrc", ".dockerconfigjson",
            "id_rsa", "id_ed25519", "id_ecdsa", "id_dsa",
            "authorized_keys", "known_hosts", "google-services.json",
            "firebase-adminsdk.json"
        )
        private val SENSITIVE_EXTENSIONS =
            Regex("\\.(?:pem|key|p8|p12|pfx|jks|keystore|ppk|der|mobileprovision|tfstate)(?:\\.backup)?$", RegexOption.IGNORE_CASE)
        private val SENSITIVE_NAME_PATTERN =
            Regex("(?:^|[._-])(?:secret|secrets|credential|credentials|private[-_]?key|api[-_]?key|access[-_]?token|refresh[-_]?token|service[-_]?account)(?:[._-]|$)", RegexOption.IGNORE_CASE)
        private val SENSITIVE_CONTENT_PATTERNS = listOf(
            Regex("-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----"),
            Regex("(?i)-----BEGIN PGP PRIVATE KEY BLOCK-----"),
            Regex("(?i)AKIA[0-9A-Z]{16}"),
            Regex("\\bgh[pousr]_[A-Za-z0-9_]{20,}\\b"),
            Regex("\\bAIza[0-9A-Za-z_-]{35}\\b"),
            Regex("\\bxox[baprs]-[A-Za-z0-9-]{10,}\\b"),
            Regex("(?i)(?:api[_-]?key|client[_-]?secret|access[_-]?token)\\s*[:=]\\s*['\"]?[^\\s'\"]{12,}")
        )
    }
}
