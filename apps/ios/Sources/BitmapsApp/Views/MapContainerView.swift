import SwiftUI
import MapLibre

public struct MapContainerView: UIViewRepresentable {
    public var styleURL: URL
    public var center: CLLocationCoordinate2D
    public var zoom: Double

    public init(
        styleURL: URL = URL(string: "https://bitmaps.app/styles/vga-dark.json")!,
        center: CLLocationCoordinate2D = CLLocationCoordinate2D(latitude: 40.7128, longitude: -74.0060),
        zoom: Double = 12
    ) {
        self.styleURL = styleURL
        self.center = center
        self.zoom = zoom
    }

    public func makeUIView(context: Context) -> MLNMapView {
        let mapView = MLNMapView(frame: .zero, styleURL: styleURL)
        mapView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        mapView.setCenter(center, zoomLevel: zoom, animated: false)
        mapView.showsUserLocation = true
        mapView.attributionButton.isHidden = true
        return mapView
    }

    public func updateUIView(_ uiView: MLNMapView, context: Context) {
        if uiView.styleURL != styleURL {
            uiView.styleURL = styleURL
        }
        let dLat = abs(uiView.centerCoordinate.latitude - center.latitude)
        let dLng = abs(uiView.centerCoordinate.longitude - center.longitude)
        if dLat > 0.0005 || dLng > 0.0005 {
            uiView.setCenter(center, zoomLevel: zoom, animated: true)
        }
    }
}
