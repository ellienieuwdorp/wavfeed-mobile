import ExpoModulesCore

public final class BackgroundRefreshModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BackgroundRefresh")

    Events("run", "expire")

    OnStartObserving("run") {
      DispatchQueue.main.async { RefreshRuns.shared.listener = self }
    }

    AsyncFunction("start") { RefreshRuns.shared.start() }.runOnQueue(.main)

    AsyncFunction("stop") { RefreshRuns.shared.stop() }.runOnQueue(.main)

    AsyncFunction("finish") { (id: Int) in RefreshRuns.shared.finish(id, success: true) }.runOnQueue(.main)

    AsyncFunction("isAllowed") { UIApplication.shared.backgroundRefreshStatus == .available }.runOnQueue(.main)
  }
}
