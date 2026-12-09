enum NexusEnvironment {
  development,
  staging,
  production,
}

class EnvironmentConfig {
  const EnvironmentConfig._();

  static const String rawEnv = String.fromEnvironment('NEXUS_ENV', defaultValue: 'development');

  /// Optional explicit URLs injected via --dart-define at build time.
  static const String webUrlDefine = String.fromEnvironment('NEXUS_WEB_URL');
  static const String gatewayUrlDefine = String.fromEnvironment('NEXUS_GATEWAY_URL');
  static const String apiUrlDefine = String.fromEnvironment('NEXUS_API_URL');
  static const String aiUrlDefine = String.fromEnvironment('NEXUS_AI_URL');
  static const String ollamaUrlDefine = String.fromEnvironment('NEXUS_OLLAMA_URL');

  /// Environment-specific base domains/URLs injected via --dart-define for CI/CD releases.
  static const String stagingBaseUrlDefine = String.fromEnvironment('NEXUS_STAGING_BASE_URL');
  static const String productionBaseUrlDefine = String.fromEnvironment('NEXUS_PRODUCTION_BASE_URL');

  static NexusEnvironment parseEnvironment(String? value) {
    switch ((value ?? '').trim().toLowerCase()) {
      case 'staging':
      case 'stage':
        return NexusEnvironment.staging;
      case 'production':
      case 'prod':
        return NexusEnvironment.production;
      default:
        return NexusEnvironment.development;
    }
  }

  static NexusEnvironment get compileTimeEnvironment => parseEnvironment(rawEnv);
}
