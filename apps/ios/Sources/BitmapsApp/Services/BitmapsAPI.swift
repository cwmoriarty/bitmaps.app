import Foundation
import CoreLocation

public actor BitmapsAPI {
    public static let shared = BitmapsAPI()
    public var proxyBaseURL = URL(string: "https://bitmaps-api-proxy.cwm-853.workers.dev")!

    public func search(query: String, near: CLLocationCoordinate2D? = nil) async throws -> [Place] {
        var components = URLComponents(url: proxyBaseURL.appendingPathComponent("api/geocode"), resolvingAgainstBaseURL: false)!
        var items = [URLQueryItem(name: "q", value: query), URLQueryItem(name: "limit", value: "6")]
        if let near {
            items.append(URLQueryItem(name: "lat", value: String(format: "%.5f", near.latitude)))
            items.append(URLQueryItem(name: "lon", value: String(format: "%.5f", near.longitude)))
        }
        components.queryItems = items

        let (data, _) = try await URLSession.shared.data(from: components.url!)
        let decoded = try JSONDecoder().decode(PhotonResponse.self, from: data)
        return decoded.features.enumerated().map { idx, f in
            let lng = f.geometry.coordinates[0]
            let lat = f.geometry.coordinates[1]
            let p = f.properties
            let name = p.name ?? p.street ?? p.city ?? "\(lat), \(lng)"
            let sub = [p.city, p.state, p.country].compactMap { $0 }.joined(separator: ", ")
            return Place(id: "osm-\(p.osm_id ?? idx)", name: name, subtitle: sub, lat: lat, lng: lng)
        }
    }

    public func route(from origin: Place, to destination: Place, mode: TravelMode) async throws -> RouteResult {
        var components = URLComponents(url: proxyBaseURL.appendingPathComponent("api/route"), resolvingAgainstBaseURL: false)!
        let coords = "\(origin.lng),\(origin.lat);\(destination.lng),\(destination.lat)"
        components.queryItems = [
            URLQueryItem(name: "profile", value: mode.osrmProfile),
            URLQueryItem(name: "coords", value: coords)
        ]

        let (data, _) = try await URLSession.shared.data(from: components.url!)
        let decoded = try JSONDecoder().decode(OSRMResponse.self, from: data)
        guard let first = decoded.routes.first else {
            throw URLError(.cannotParseResponse)
        }

        let polyline = first.geometry.coordinates.map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) }
        let maneuvers = first.legs.flatMap { leg in
            leg.steps.map { step in
                let text = step.name.isEmpty ? step.maneuver.type.uppercased() : "\(step.maneuver.type.uppercased()) ON \(step.name)"
                return RouteManeuver(
                    instruction: text,
                    distanceMeters: step.distance,
                    lat: step.maneuver.location[1],
                    lng: step.maneuver.location[0]
                )
            }
        }

        return RouteResult(
            mode: mode,
            distanceMeters: first.distance,
            durationSeconds: first.duration,
            coordinates: polyline,
            maneuvers: maneuvers
        )
    }
}

private struct PhotonResponse: Decodable {
    struct Feature: Decodable {
        struct Geometry: Decodable { let coordinates: [Double] }
        struct Props: Decodable {
            let osm_id: Int?
            let name: String?
            let street: String?
            let city: String?
            let state: String?
            let country: String?
        }
        let geometry: Geometry
        let properties: Props
    }
    let features: [Feature]
}

private struct OSRMResponse: Decodable {
    struct Route: Decodable {
        struct Geometry: Decodable { let coordinates: [[Double]] }
        struct Leg: Decodable {
            struct Step: Decodable {
                struct Maneuver: Decodable {
                    let type: String
                    let location: [Double]
                }
                let distance: Double
                let name: String
                let maneuver: Maneuver
            }
            let steps: [Step]
        }
        let distance: Double
        let duration: Double
        let geometry: Geometry
        let legs: [Leg]
    }
    let routes: [Route]
}
