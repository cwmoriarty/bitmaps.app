import Foundation
import CoreLocation
import AVFoundation
import Observation
#if canImport(UIKit)
import UIKit
#endif

@MainActor
@Observable
public final class NavigationVoiceManager: NSObject, CLLocationManagerDelegate {
    public private(set) var currentLocation: CLLocationCoordinate2D?
    public private(set) var headingDegrees: Double = 0
    public private(set) var speedMps: Double = 0
    public private(set) var activeRoute: RouteResult?
    public private(set) var activeStepIndex: Int = 0
    public var voiceEnabled: Bool = true

    private let locationManager = CLLocationManager()
    private let synthesizer = AVSpeechSynthesizer()

    public override init() {
        super.init()
        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyBestForNavigation
        locationManager.distanceFilter = 5
    }

    public func requestPermissionsAndStart() {
        locationManager.requestWhenInUseAuthorization()
        locationManager.startUpdatingLocation()
        if CLLocationManager.headingAvailable() {
            locationManager.startUpdatingHeading()
        }
    }

    public func startNavigation(route: RouteResult) {
        activeRoute = route
        activeStepIndex = 0
        requestPermissionsAndStart()
        if let first = route.maneuvers.first {
            announce(first.instruction)
        }
    }

    public func stopNavigation() {
        activeRoute = nil
        activeStepIndex = 0
        synthesizer.stopSpeaking(at: .immediate)
        locationManager.stopUpdatingLocation()
        if CLLocationManager.headingAvailable() {
            locationManager.stopUpdatingHeading()
        }
    }

    public var currentManeuver: RouteManeuver? {
        guard let route = activeRoute, route.maneuvers.indices.contains(activeStepIndex) else {
            return nil
        }
        return route.maneuvers[activeStepIndex]
    }

    private func announce(_ text: String) {
        guard voiceEnabled else { return }
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: "en-US")
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        synthesizer.speak(utterance)
        #if canImport(UIKit)
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        #endif
    }

    nonisolated public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let latest = locations.last else { return }
        Task { @MainActor in
            self.currentLocation = latest.coordinate
            self.speedMps = max(0, latest.speed)
            self.advanceManeuverIfClose(to: latest)
        }
    }

    nonisolated public func locationManager(_ manager: CLLocationManager, didUpdateHeading newHeading: CLHeading) {
        let deg = newHeading.trueHeading >= 0 ? newHeading.trueHeading : newHeading.magneticHeading
        Task { @MainActor in
            self.headingDegrees = deg
        }
    }

    private func advanceManeuverIfClose(to location: CLLocation) {
        guard let route = activeRoute else { return }
        let nextIdx = activeStepIndex + 1
        guard route.maneuvers.indices.contains(nextIdx) else { return }
        let next = route.maneuvers[nextIdx]
        let target = CLLocation(latitude: next.lat, longitude: next.lng)
        if location.distance(from: target) < 35 {
            activeStepIndex = nextIdx
            announce(next.instruction)
        }
    }
}
