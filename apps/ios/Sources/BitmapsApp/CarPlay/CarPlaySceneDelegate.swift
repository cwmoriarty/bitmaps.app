#if canImport(CarPlay)
import CarPlay
import Foundation

/// CarPlay navigation scene delegate bridging bitmaps.app OSRM routes into CPMapTemplate.
public final class CarPlaySceneDelegate: UIResponder, CPTemplateApplicationSceneDelegate, CPMapTemplateDelegate {
    private var interfaceController: CPInterfaceController?
    private let mapTemplate = CPMapTemplate()

    public func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didConnect interfaceController: CPInterfaceController
    ) {
        self.interfaceController = interfaceController
        mapTemplate.mapDelegate = self
        mapTemplate.automaticallyHidesNavigationBar = false
        interfaceController.setRootTemplate(mapTemplate, animated: false, completion: nil)
    }

    public func templateApplicationScene(
        _ templateApplicationScene: CPTemplateApplicationScene,
        didDisconnectInterfaceController interfaceController: CPInterfaceController
    ) {
        self.interfaceController = nil
    }

    public func startGuidedTrip(from origin: Place, to destination: Place, route: RouteResult) {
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
        let maneuvers: [CPManeuver] = route.maneuvers.prefix(12).map { step in
            let m = CPManeuver()
            m.instructionVariants = [step.instruction]
            m.initialTravelEstimates = CPTravelEstimates(
                distanceRemaining: Measurement(value: step.distanceMeters, unit: .meters),
                timeRemaining: route.durationSeconds
            )
            return m
        }
        session.upcomingManeuvers = maneuvers
    }
}
#endif
