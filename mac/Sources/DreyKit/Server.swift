import Foundation

/// Runs drey's Node server in the background: the same one `pnpm start` runs in a terminal.
@MainActor
final class Server {
    /// Where to find everything. `mac/build.sh` puts the code into the app, and the other two into its Info.plist.
    struct Config {
        var node: URL
        /// The folder with drey's own code: a copy inside the app, or the project itself in the tests.
        var code: URL
        var data: URL
        /// Not the port `pnpm start` uses, so the two don't get in each other's way.
        /// It has to stay the same: the page's own storage, such as the last open board, belongs to this address.
        var port = 4418
        var log = URL.libraryDirectory.appending(path: "Logs/drey.log")
    }

    struct Failure: LocalizedError {
        var errorDescription: String?
    }

    let config: Config
    let url: URL
    private var process: Process?
    private var stopping = false

    init(_ config: Config) {
        self.config = config
        url = URL(string: "http://localhost:\(config.port)")!
    }

    var isRunning: Bool { process?.isRunning ?? false }

    /// Returns once the server answers.
    func start() async throws {
        for file in [config.node, config.code.appending(path: "mac/server.ts")]
        where !FileManager.default.fileExists(atPath: file.path) {
            throw Failure(errorDescription: "\(file.path) isn’t there anymore. If you updated Node, run “pnpm ship” in the project again.")
        }
        guard await !answers() else {
            throw Failure(errorDescription: "Another program is already using port \(config.port).")
        }
        stopping = false
        FileManager.default.createFile(atPath: config.log.path, contents: nil)
        let process = try launch()
        while await !answers() {
            guard process.isRunning else {
                let log = (try? String(contentsOf: config.log, encoding: .utf8)) ?? ""
                throw Failure(errorDescription: "The server stopped right away.\n\n\(log.suffix(1000))")
            }
            try await Task.sleep(for: .milliseconds(50))
        }
        restartWhenItStops(process)
    }

    /// Lets the server finish what it is doing and close the database.
    func stop() async {
        stopping = true
        guard let process, process.isRunning else { return }
        process.terminate()
        for _ in 0..<60 where process.isRunning {
            try? await Task.sleep(for: .milliseconds(50))
        }
    }

    private func launch() throws -> Process {
        let log = try FileHandle(forWritingTo: config.log)
        try log.seekToEnd()

        let process = Process()
        process.executableURL = config.node
        process.arguments = ["--disable-warning=ExperimentalWarning", config.code.appending(path: "mac/server.ts").path]
        process.currentDirectoryURL = config.code
        process.environment = ProcessInfo.processInfo.environment.merging(
            ["PORT": String(config.port), "DREY_DATA": config.data.path], uniquingKeysWith: { _, ours in ours })
        // Never written to. It closes when this app is gone, however that happened, and mac/server.ts waits for that.
        process.standardInput = Pipe()
        process.standardOutput = log
        process.standardError = log
        try process.run()
        self.process = process
        return process
    }

    /// The page keeps unsaved changes and tries again every two seconds, so a restart is all it needs.
    private func restartWhenItStops(_ process: Process) {
        Task {
            while process.isRunning { try? await Task.sleep(for: .seconds(1)) }
            guard !stopping else { return }
            // If this fails too, try again in a second.
            restartWhenItStops((try? launch()) ?? process)
        }
    }

    private func answers() async -> Bool {
        var request = URLRequest(url: url.appending(path: "api/boards"), timeoutInterval: 2)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        return (try? await URLSession.shared.data(for: request)) != nil
    }
}
