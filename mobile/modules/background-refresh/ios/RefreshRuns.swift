import BackgroundTasks
import ExpoModulesCore

// The requests for a BGAppRefreshTask and the one run iOS has open. Used on the main queue.
final class RefreshRuns {
  static let shared = RefreshRuns()

  private static let identifier = "com.wavfeed.app.refresh"
  private static let wantedKey = "backgroundRefreshWanted"
  private static let earliest: TimeInterval = 15 * 60
  // iOS ends a run, and the process with it, at about 30 seconds.
  private static let limit: DispatchTimeInterval = .seconds(25)
  // What JavaScript gets to settle between its abort and the task's completion.
  private static let settling: DispatchTimeInterval = .seconds(1)

  private var open: (id: Int, task: BGTask)?
  private var lastId = 0

  // Set once JavaScript listens, which on a cold launch is after the run began.
  weak var listener: Module? {
    didSet { announce() }
  }

  private var wanted: Bool {
    get { UserDefaults.standard.bool(forKey: Self.wantedKey) }
    set { UserDefaults.standard.set(newValue, forKey: Self.wantedKey) }
  }

  func register() {
    BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.identifier, using: .main) { self.begin($0) }
  }

  func start() {
    wanted = true
    submitIfNonePending()
  }

  func stop() {
    wanted = false
    BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Self.identifier)
  }

  // A second request would replace the pending one and push its earliest begin back.
  func submitIfNonePending() {
    guard wanted else { return }
    BGTaskScheduler.shared.getPendingTaskRequests { requests in
      if !requests.contains(where: { $0.identifier == Self.identifier }) { self.submit() }
    }
  }

  func finish(_ id: Int, success: Bool) {
    guard let run = open, run.id == id else { return }
    open = nil
    run.task.setTaskCompleted(success: success)
  }

  private func submit() {
    guard wanted else { return }
    let request = BGAppRefreshTaskRequest(identifier: Self.identifier)
    request.earliestBeginDate = Date(timeIntervalSinceNow: Self.earliest)
    do {
      try BGTaskScheduler.shared.submit(request)
    } catch {
      log.warn("Background refresh was not scheduled: \(error.localizedDescription)")
    }
  }

  private func begin(_ task: BGTask) {
    submit()
    if let run = open { finish(run.id, success: false) }
    lastId += 1
    let id = lastId
    open = (id, task)
    task.expirationHandler = { DispatchQueue.main.async { self.expire(id) } }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.limit) { self.expire(id) }
    announce()
    HeadlessStart.shared.startUnlessSceneConnects()
  }

  private func announce() {
    if let run = open { listener?.sendEvent("run", ["id": run.id]) }
  }

  private func expire(_ id: Int) {
    guard open?.id == id else { return }
    listener?.sendEvent("expire")
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.settling) { self.finish(id, success: false) }
  }
}
