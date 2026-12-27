#if canImport(CarPlay)
import CarPlay
import Foundation
import MapKit
import UIKit

/// CarPlay navigation scene delegate bridging bitmaps.app OSRM routes into CPMapTemplate.
public final class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate, CPMapTemplateDelegate {
    private var interfaceController: CPInterfaceController?
    private var carWindow: CPWindow?
    private var activeSession: CPNavigationSession?
    private let mapTemplate = CPMapTemplate()

    public func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didConnect interfaceController: CPInterfaceController,
        to window: CPWindow
    ) {
        self.interfaceController = interfaceController
        self.carWindow = window
        mapTemplate.mapDelegate = self
        mapTemplate.automaticallyHidesNavigationBar = false
        interfaceController.setRootTemplate(mapTemplate, animated: false, completion: nil)
    }

    public func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didDisconnectInterfaceController interfaceController: CPInterfaceController,
        from window: CPWindow
    ) {
        activeSession?.finishTrip()
        activeSession = nil
        self.interfaceController = nil
        self.carWindow = nil
    }

    public func startGuidedTrip(from origin: Place, to destination: Place, route: RouteResult) {
        activeSession?.cancelTrip()
        let originItem = MKMapItem(placemark: MKPlacemark(coordinate: origin.coordinate))
        originItem.name = origin.name
        let destItem = MKMapItem(placemark: MKPlacemark(coordinate: destination.coordinate))
        destItem.name = destination.name
        let choice = CPRouteChoice(
            summaryVariants: ["\(Int(route.durationSeconds / 60)) min"],
            additionalInformationVariants: [route.mode.label],
            selectionSummaryVariants: [destination.name]
        )
        let trip = CPTrip(origin: originItem, destination: destItem, routeChoices: [choice])
        let session = mapTemplate.startNavigationSession(for: trip)
        activeSession = session
        var remainingDistance = route.distanceMeters
        let avgSpeedMps = max(1.0, route.distanceMeters / max(1.0, route.durationSeconds))
        let maneuvers: [CPManeuver] = route.maneuvers.prefix(12).map { step in
            let m = CPManeuver()
            m.instructionVariants = [step.instruction]
            m.initialTravelEstimates = CPTravelEstimates(
                distanceRemaining: Measurement(value: max(0, step.distanceMeters), unit: .meters),
                timeRemaining: max(0, remainingDistance / avgSpeedMps)
            )
            remainingDistance = max(0, remainingDistance - step.distanceMeters)
            return m
        }
        session.upcomingManeuvers = maneuvers
    }

    public func endGuidedTrip() {
        activeSession?.finishTrip()
        activeSession = nil
    }
}
#endif
