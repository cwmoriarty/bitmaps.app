import Foundation

public struct OfflineArchiveRecord: Identifiable, Codable, Equatable {
    public let id: String
    public let name: String
    public let remoteURL: URL
    public let localFilename: String
    public let sizeBytes: Int64
    public let downloadedAt: Date
}

/// Manages local downloads of regional Cloudflare R2 `.pmtiles` archives for zero-signal navigation.
public actor OfflineTileStore {
    public static let shared = OfflineTileStore()
    private let fileManager = FileManager.default

    private var storeDirectory: URL {
        let docs = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        let dir = docs.appendingPathComponent("BitmapsOfflineTiles", isDirectory: true)
        try? fileManager.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private var indexURL: URL {
        storeDirectory.appendingPathComponent("index.json")
    }

    public func listArchives() -> [OfflineArchiveRecord] {
        guard let data = try? Data(contentsOf: indexURL),
              let records = try? JSONDecoder().decode([OfflineArchiveRecord].self, from: data)
        else { return [] }
        return records
    }

    public func downloadArchive(name: String, from remoteURL: URL) async throws -> OfflineArchiveRecord {
        let (tempURL, response) = try await URLSession.shared.download(from: remoteURL)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        let safeName = name.lowercased().replacingOccurrences(of: "[^a-z0-9]+", with: "-", options: .regularExpression)
        let filename = "\(safeName)-\(Int(Date().timeIntervalSince1970)).pmtiles"
        let destURL = storeDirectory.appendingPathComponent(filename)
        try? fileManager.removeItem(at: destURL)
        try fileManager.moveItem(at: tempURL, to: destURL)
        let attrs = try fileManager.attributesOfItem(atPath: destURL.path)
        let size = (attrs[.size] as? NSNumber)?.int64Value ?? 0

        let record = OfflineArchiveRecord(
            id: UUID().uuidString,
            name: name,
            remoteURL: remoteURL,
            localFilename: filename,
            sizeBytes: size,
            downloadedAt: Date()
        )
        var all = listArchives()
        all.insert(record, at: 0)
        if let encoded = try? JSONEncoder().encode(all) {
            try? encoded.write(to: indexURL, options: .atomic)
        }
        return record
    }

    public func localURL(for record: OfflineArchiveRecord) -> URL {
        storeDirectory.appendingPathComponent(record.localFilename)
    }

    public func deleteArchive(id: String) {
        var all = listArchives()
        if let idx = all.firstIndex(where: { $0.id == id }) {
            let rec = all.remove(at: idx)
            try? fileManager.removeItem(at: localURL(for: rec))
            if let encoded = try? JSONEncoder().encode(all) {
                try? encoded.write(to: indexURL, options: .atomic)
            }
        }
    }
}
