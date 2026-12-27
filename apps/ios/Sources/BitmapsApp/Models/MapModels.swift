import Foundation
import CoreLocation

public enum TravelMode: String, CaseIterable, Identifiable, Codable, Sendable {
    case driving
    case cycling
    case walking

    public var id: String { rawValue }
    public var osrmProfile: String { self == .walking ? "foot" : rawValue }
    public var label: String { rawValue.uppercased() }
}

public enum SavedPlaceTag: String, CaseIterable, Codable, Sendable {
    case home, work, favorite, pin
}

public struct Place: Identifiable, Codable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let subtitle: String
    public let lat: Double
    public let lng: Double

    public init(id: String, name: String, subtitle: String, lat: Double, lng: Double) {
        self.id = id
        self.name = name
        self.subtitle = subtitle
        self.lat = lat
        self.lng = lng
    }

    public var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }
}

public struct RouteManeuver: Identifiable, Equatable, Sendable {
    public let id: UUID
    public let instruction: String
    public let distanceMeters: Double
    public let lat: Double
    public let lng: Double

    public init(id: UUID = UUID(), instruction: String, distanceMeters: Double, lat: Double, lng: Double) {
        self.id = id
        self.instruction = instruction
        self.distanceMeters = distanceMeters
        self.lat = lat
        self.lng = lng
    }
}

public struct RouteResult: Equatable, Sendable {
    public let mode: TravelMode
    public let distanceMeters: Double
    public let durationSeconds: Double
    public let coordinates: [CLLocationCoordinate2D]
    public let maneuvers: [RouteManeuver]

    public init(
        mode: TravelMode,
        distanceMeters: Double,
        durationSeconds: Double,
        coordinates: [CLLocationCoordinate2D],
        maneuvers: [RouteManeuver]
    ) {
        self.mode = mode
        self.distanceMeters = distanceMeters
        self.durationSeconds = durationSeconds
        self.coordinates = coordinates
        self.maneuvers = maneuvers
    }

    public static func == (lhs: RouteResult, rhs: RouteResult) -> Bool {
        guard lhs.mode == rhs.mode,
              lhs.distanceMeters == rhs.distanceMeters,
              lhs.durationSeconds == rhs.durationSeconds,
              lhs.maneuvers == rhs.maneuvers,
              lhs.coordinates.count == rhs.coordinates.count
        else { return false }
        return zip(lhs.coordinates, rhs.coordinates).allSatisfy {
            $0.latitude == $1.latitude && $0.longitude == $1.longitude
        }
    }
}
