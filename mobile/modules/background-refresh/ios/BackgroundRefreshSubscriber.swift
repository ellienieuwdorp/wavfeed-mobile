import ExpoModulesCore

public final class BackgroundRefreshSubscriber: ExpoAppDelegateSubscriber {
  // iOS takes launch handlers only until this returns.
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    RefreshRuns.shared.register()
    return true
  }

  public func applicationDidEnterBackground(_ application: UIApplication) {
    RefreshRuns.shared.submitIfNonePending()
  }
}
