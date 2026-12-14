import Foundation
import CoreLocation

public enum TravelMode: String, CaseIterable, Identifiable, Codable {
    case driving
    case cycling
    case walking

    public var id: String { rawValue }
    public var osrmProfile: String { self == .walking ? "foot" : rawValue }
    public var label: String { rawValue.uppercased() }
}

public enum SavedPlaceTag: String, CaseIterable, Codable {
    case home, work, favorite, pin
}

public struct Place: Identifiable, Codable, Equatable {
    public let id: String
    public let name: String
    public let subtitle: String
    public let lat: Double
    public let lng: Double

    public var coordinate: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: lat, longitude: lng)
    }
}

public struct RouteManeuver: Identifiable, Equatable {
    public let id = UUID()
    public let instruction: String
    public let distanceMeters: Double
    public let lat: Double
    public let lng: Double
}

public struct RouteResult: Equatable {
    public let mode: TravelMode
    public let distanceMeters: Double
    public let durationSeconds: Double
    public let coordinates: [CLLocationCoordinate2D]
    public let maneuvers: [RouteManeuver]
}
