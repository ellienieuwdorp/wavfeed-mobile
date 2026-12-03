import EXUpdates
import Expo

// Starts React Native for a launch that connects no scene, since Expo starts it only from ExpoAppSceneDelegate.
// expo-updates picks the bundle as on any launch, and a scene that connects later mounts into the running host.
final class HeadlessStart: NSObject, AppControllerDelegate {
  static let shared = HeadlessStart()

  // UIKit connects a launch's scene shortly after the launch handler runs.
  private static let sceneGrace: DispatchTimeInterval = .seconds(1)

  private var provider: ExpoReactNativeFactoryProvider? {
    UIApplication.shared.delegate as? ExpoReactNativeFactoryProvider
  }

  func startUnlessSceneConnects() {
    // A debug build's dev launcher needs a window to pick the bundle.
    guard !EXAppDefines.APP_DEBUG else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.sceneGrace) { self.start() }
  }

  func appController(_ appController: AppControllerInterface, didStartWithSuccess success: Bool) {
    guard let provider, let factory = provider.reactNativeFactory, !BackgroundRefreshHasHost(factory) else { return }
    if provider.window == nil { return BackgroundRefreshStartHost(factory, appController.launchAssetUrl()) }
    // A scene that connected meanwhile waits in expo-updates' own handler, whose place this delegate took.
    ExpoAppDelegateSubscriberRepository.reactDelegateHandlers
      .compactMap { $0 as? ExpoUpdatesReactDelegateHandler }
      .forEach { $0.appController(appController, didStartWithSuccess: success) }
  }

  private func start() {
    // ExpoAppSceneDelegate sets the window as it starts React Native.
    guard let provider, provider.window == nil, let factory = provider.reactNativeFactory else { return }
    AppController.initializeWithoutStarting()
    let controller = AppController.sharedInstance
    if !controller.isActiveController {
      BackgroundRefreshStartHost(factory, nil)
    } else if !controller.isStarted {
      controller.delegate = self
      controller.start()
    }
  }
}
