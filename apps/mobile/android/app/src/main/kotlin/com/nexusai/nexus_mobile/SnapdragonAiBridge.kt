package com.nexusai.nexus_mobile

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import java.io.File

/**
 * Hardware-verified probe & runtime interface for Qualcomm Snapdragon SoCs,
 * Qualcomm AI Engine Direct (QNN), ONNX Runtime QNN EP, and Qualcomm Genie.
 *
 * Strictly distinguishes verified Hexagon NPU availability from CPU fallback:
 * npuAvailable is true ONLY when a Qualcomm SoC, QNN/Genie native library,
 * and compiled model artifact bundle are all verified on-device.
 */
class SnapdragonAiBridge(private val context: Context) {

    fun probeCapabilities(): Map<String, Any> {
        val socManufacturer = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Build.SOC_MANUFACTURER ?: ""
        } else {
            ""
        }
        val socModel = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Build.SOC_MODEL ?: ""
        } else {
            ""
        }
        val hardware = Build.HARDWARE ?: ""
        val board = Build.BOARD ?: ""
        val abis = Build.SUPPORTED_ABIS?.toList() ?: emptyList()

        val combinedSig = "$socManufacturer $socModel $hardware $board".lowercase()
        val isQualcommSoc = combinedSig.contains("qti") ||
            combinedSig.contains("qualcomm") ||
            combinedSig.contains("snapdragon") ||
            hardware.lowercase().startsWith("qcom") ||
            Regex("^sm\\d{4}").containsMatchIn(socModel.lowercase())

        val isArm64 = abis.contains("arm64-v8a")

        val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        activityManager?.getMemoryInfo(memInfo)
        val totalRamMb = (memInfo.totalMem / (1024L * 1024L)).toInt()
        val availRamMb = (memInfo.availMem / (1024L * 1024L)).toInt()

        val nativeLibDir = context.applicationInfo.nativeLibraryDir
        val libSearchPaths = listOfNotNull(
            nativeLibDir,
            "/vendor/lib64",
            "/odm/lib64",
            "/vendor/lib64/rfsa/adsp"
        )

        fun hasNativeLib(libName: String): Boolean {
            return libSearchPaths.any { dir -> File(dir, libName).exists() }
        }

        val hasQnnHtp = hasNativeLib("libQnnHtp.so")
        val hasQnnCpu = hasNativeLib("libQnnCpu.so")
        val hasOnnxQnn = hasNativeLib("libonnxruntime_qnn.so")
        val hasGenie = hasNativeLib("libGenie.so")

        val modelDir = File(context.filesDir, "nexus_models")
        val hasProvisionedModels = modelDir.exists() &&
            (modelDir.listFiles()?.any { it.isFile && (it.name.endsWith(".bin") || it.name.endsWith(".dlc") || it.name.endsWith(".onnx") || it.name.endsWith(".tflite")) } == true)

        val runtimeReady = (hasQnnHtp || hasOnnxQnn || hasGenie) && isArm64
        val npuAvailable = isQualcommSoc && runtimeReady && hasProvisionedModels

        val missing = mutableListOf<String>()
        if (!isQualcommSoc) missing.add("Qualcomm Snapdragon SoC not detected")
        if (!isArm64) missing.add("arm64-v8a ABI required for Hexagon HTP")
        if (!(hasQnnHtp || hasOnnxQnn || hasGenie)) missing.add("QNN HTP / ONNX QNN EP / Genie native libraries not bundled")
        if (!hasProvisionedModels) missing.add("Compiled Qualcomm AI Hub model artifacts not provisioned in files/nexus_models")

        val activeBackend = when {
            npuAvailable && hasGenie -> "qualcomm_genie_htp"
            npuAvailable && hasQnnHtp -> "qualcomm_qnn_htp"
            npuAvailable && hasOnnxQnn -> "onnxruntime_qnn_ep"
            hasQnnCpu -> "qnn_cpu_fallback"
            else -> "cpu_deterministic_fallback"
        }

        return mapOf(
            "platform" to "android",
            "socManufacturer" to socManufacturer,
            "socModel" to socModel,
            "hardware" to hardware,
            "supportedAbis" to abis,
            "isQualcommSoc" to isQualcommSoc,
            "isArm64" to isArm64,
            "totalRamMb" to totalRamMb,
            "availableRamMb" to availRamMb,
            "hasQnnHtpLib" to hasQnnHtp,
            "hasQnnCpuLib" to hasQnnCpu,
            "hasOnnxRuntimeQnnLib" to hasOnnxQnn,
            "hasGenieLib" to hasGenie,
            "hasProvisionedModels" to hasProvisionedModels,
            "npuAvailable" to npuAvailable,
            "activeBackend" to activeBackend,
            "missingPrerequisites" to missing
        )
    }

    fun runNativeInference(prompt: String, modelId: String): Map<String, Any> {
        val caps = probeCapabilities()
        if (caps["npuAvailable"] != true) {
            return mapOf(
                "executed" to false,
                "errorCode" to "RUNTIME_NOT_PROVISIONED",
                "activeBackend" to (caps["activeBackend"] ?: "cpu_deterministic_fallback"),
                "missingPrerequisites" to (caps["missingPrerequisites"] ?: emptyList<String>()),
                "promptLength" to prompt.length,
                "modelId" to modelId
            )
        }

        // Physical Snapdragon + bundled JNI QNN/Genie native library invocation hook
        return mapOf(
            "executed" to false,
            "errorCode" to "JNI_BINDING_STUB",
            "activeBackend" to (caps["activeBackend"] ?: "qualcomm_qnn_htp"),
            "missingPrerequisites" to listOf("Load libnexus_qnn_jni.so native inference bridge"),
            "promptLength" to prompt.length,
            "modelId" to modelId
        )
    }
}
