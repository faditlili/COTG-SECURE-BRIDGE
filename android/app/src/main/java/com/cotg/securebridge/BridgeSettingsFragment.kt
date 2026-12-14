package com.cotg.securebridge

import android.content.Context
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.fragment.app.Fragment

/** Small IDE-hosted surface that obtains a valid Activity context for dialogs. */
class BridgeSettingsFragment : Fragment() {
    var onPairRequested: ((Context) -> Unit)? = null

    override fun onCreateView(
        inflater: android.view.LayoutInflater,
        container: ViewGroup?,
        savedInstanceState: Bundle?,
    ): View {
        val layout = LinearLayout(requireContext()).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 24, 24, 24)
        }
        layout.addView(TextView(requireContext()).apply {
            text = "COTG Secure Bridge\nقراءة فقط للملفات المفتوحة في محرر CodeOnTheGo."
            textSize = 16f
        })
        layout.addView(Button(requireContext()).apply {
            text = "ربط جهاز CodeOnTheGo"
            setOnClickListener { onPairRequested?.invoke(requireContext()) }
        })
        return layout
    }
}
