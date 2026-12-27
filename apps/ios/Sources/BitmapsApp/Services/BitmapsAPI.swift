import Foundation
import CoreLocation

public actor BitmapsAPI {
    public static let shared = BitmapsAPI()
    public var proxyBaseURL = URL(string: "https://api.bitmaps.app")!

    public func fetchIpGeolocation() async -> CLLocationCoordinate2D? {
        let url = proxyBaseURL.appendingPathComponent("api/ip-geo")
        guard let (data, response) = try? await URLSession.shared.data(from: url),
              let http = response as? HTTPURLResponse,
              http.statusCode == 200,
              let decoded = try? JSONDecoder().decode(IpGeoResponse.self, from: data)
        else { return nil }
        return CLLocationCoordinate2D(latitude: decoded.lat, longitude: decoded.lng)
    }

    public func search(query: String, near: CLLocationCoordinate2D? = nil) async throws -> [Place] {
        var components = URLComponents(url: proxyBaseURL.appendingPathComponent("api/geocode"), resolvingAgainstBaseURL: false)!
        var items = [URLQueryItem(name: "q", value: query), URLQueryItem(name: "limit", value: "6")]
        if let near {
            items.append(URLQueryItem(name: "lat", value: String(format: "%.5f", near.latitude)))
            items.append(URLQueryItem(name: "lon", value: String(format: "%.5f", near.longitude)))
        }
        components.queryItems = items

        guard let url = components.url else { throw URLError(.badURL) }
        let (data, response) = try await URLSession.shared.data(from: url)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        let decoded = try JSONDecoder().decode(PhotonResponse.self, from: data)
        return decoded.features.enumerated().compactMap { idx, f in
            guard f.geometry.coordinates.count >= 2 else { return nil }
            let lng = f.geometry.coordinates[0]
            let lat = f.geometry.coordinates[1]
            let p = f.properties
            let name = p.name ?? p.street ?? p.city ?? "\(lat), \(lng)"
            let sub = [p.city, p.state, p.country].compactMap { $0 }.joined(separator: ", ")
            return Place(id: "osm-\(p.osm_id ?? idx)", name: name, subtitle: sub, lat: lat, lng: lng)
        }
    }

    public func reverseGeocode(lat: Double, lng: Double) async throws -> Place {
        var components = URLComponents(url: proxyBaseURL.appendingPathComponent("api/reverse"), resolvingAgainstBaseURL: false)!
        components.queryItems = [
            URLQueryItem(name: "lat", value: String(format: "%.5f", lat)),
            URLQueryItem(name: "lon", value: String(format: "%.5f", lng))
        ]
        guard let url = components.url else { throw URLError(.badURL) }
        let (data, response) = try await URLSession.shared.data(from: url)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        let decoded = try JSONDecoder().decode(PhotonResponse.self, from: data)
        if let f = decoded.features.first {
            let p = f.properties
            let name = p.name ?? p.street ?? p.city ?? "Dropped Pin"
            let sub = [p.city, p.state, p.country].compactMap { $0 }.joined(separator: ", ")
            return Place(id: "osm-\(p.osm_id ?? 0)", name: name, subtitle: sub, lat: lat, lng: lng)
        }
        return Place(id: "pin-\(lat)-\(lng)", name: "Dropped Pin", subtitle: String(format: "%.5f, %.5f", lat, lng), lat: lat, lng: lng)
    }

    public func route(from origin: Place, to destination: Place, mode: TravelMode) async throws -> RouteResult {
        var components = URLComponents(url: proxyBaseURL.appendingPathComponent("api/route"), resolvingAgainstBaseURL: false)!
        let coords = "\(origin.lng),\(origin.lat);\(destination.lng),\(destination.lat)"
        components.queryItems = [
            URLQueryItem(name: "profile", value: mode.osrmProfile),
            URLQueryItem(name: "coords", value: coords)
        ]

        guard let url = components.url else { throw URLError(.badURL) }
        let (data, response) = try await URLSession.shared.data(from: url)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        let decoded = try JSONDecoder().decode(OSRMResponse.self, from: data)
        guard let first = decoded.routes.first else {
            throw URLError(.cannotParseResponse)
        }

        let polyline = first.geometry.coordinates.compactMap { pair -> CLLocationCoordinate2D? in
            guard pair.count >= 2 else { return nil }
            return CLLocationCoordinate2D(latitude: pair[1], longitude: pair[0])
        }
        let maneuvers = first.legs.flatMap { leg in
            leg.steps.compactMap { step -> RouteManeuver? in
                guard step.maneuver.location.count >= 2 else { return nil }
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

private struct IpGeoResponse: Decodable {
    let lat: Double
    let lng: Double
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
