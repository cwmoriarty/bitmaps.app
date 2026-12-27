import SwiftUI
import CoreLocation

public struct ContentView: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.horizontalSizeClass) private var sizeClass

    @State private var navManager = NavigationVoiceManager()
    @State private var query = ""
    @State private var results: [Place] = []
    @State private var selectedPlace: Place?
    @State private var savedPlaces: [Place] = []
    @State private var travelMode: TravelMode = .driving
    @State private var activeStyle = "VGA-VEC"
    @State private var showGrid = true
    @State private var routeLoading = false
    @FocusState private var searchFocused: Bool

    public init() {}

    public var body: some View {
        Group {
            if sizeClass == .regular {
                // iPad split workstation layout (340pt beveled GIS tool window)
                HStack(spacing: 0) {
                    workstationPanel
                        .frame(width: 340)
                        .vgaWindow()
                    mapStage
                }
            } else {
                // iPhone full-screen map + floating 44pt VGA touch chrome
                ZStack(alignment: .top) {
                    mapStage
                    VStack(spacing: 8) {
                        if let maneuver = navManager.currentManeuver {
                            activeNavBanner(maneuver)
                        } else {
                            searchBar
                        }
                        if !results.isEmpty {
                            resultsList
                        }
                        Spacer()
                        if let place = selectedPlace, navManager.activeRoute == nil {
                            placeSheet(place)
                        }
                    }
                    .padding(10)
                    .padding(.bottom, 28)
                }
            }
        }
        .font(.system(.caption, design: .monospaced))
        .foregroundStyle(VGATheme.text(scheme))
        .task {
            navManager.requestPermissionsAndStart()
        }
    }

    private var mapStage: some View {
        ZStack(alignment: .bottom) {
            MapContainerView(
                styleURL: URL(string: scheme == .dark
                    ? "https://tiles.openfreemap.org/styles/dark"
                    : "https://tiles.openfreemap.org/styles/liberty")!,
                center: selectedPlace?.coordinate ?? navManager.currentLocation ?? CLLocationCoordinate2D(latitude: 42.3601, longitude: -71.0589),
                zoom: selectedPlace != nil ? 14 : 12
            )
            .ignoresSafeArea()
            if showGrid {
                Canvas { ctx, size in
                    let step: CGFloat = 64
                    var path = Path()
                    var x: CGFloat = 0
                    while x < size.width {
                        path.move(to: CGPoint(x: x, y: 0))
                        path.addLine(to: CGPoint(x: x, y: size.height))
                        x += step
                    }
                    var y: CGFloat = 0
                    while y < size.height {
                        path.move(to: CGPoint(x: 0, y: y))
                        path.addLine(to: CGPoint(x: size.width, y: y))
                        y += step
                    }
                    ctx.stroke(path, with: .color(VGATheme.accent(scheme).opacity(0.12)), lineWidth: 1)
                }
                .allowsHitTesting(false)
            }
            statusBar
        }
    }

    private var workstationPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("BITMAPS.APP // \(activeStyle)")
                    .font(.system(.caption, design: .monospaced).bold())
                Spacer()
                Button(showGrid ? "GRID:ON" : "GRID:OFF") { showGrid.toggle() }
                    .frame(minHeight: 32)
            }
            .padding(8)
            .background(VGATheme.accent(scheme))
            .foregroundStyle(VGATheme.onAccent(scheme))

            if let maneuver = navManager.currentManeuver {
                activeNavBanner(maneuver)
            }

            searchBar
            if !results.isEmpty {
                resultsList
            }
            if let place = selectedPlace {
                placeSheet(place)
            }
            if !savedPlaces.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("SAVED (\(savedPlaces.count))").bold()
                    ForEach(savedPlaces) { sp in
                        Button {
                            selectedPlace = sp
                        } label: {
                            HStack {
                                Text(sp.name)
                                Spacer()
                            }
                            .frame(minHeight: 44)
                            .padding(.horizontal, 8)
                            .vgaInset()
                        }
                    }
                }
            }
            Spacer()
        }
        .padding(10)
    }

    private var searchBar: some View {
        HStack(spacing: 6) {
            TextField("SEARCH PLACES...", text: $query)
                .focused($searchFocused)
                .textInputAutocapitalization(.never)
                .padding(.horizontal, 8)
                .frame(height: 44)
                .vgaInset()
                .onSubmit { runSearch() }
            Button("GO") { runSearch() }
                .frame(width: 48, height: 44)
                .background(VGATheme.accent(scheme))
                .foregroundStyle(VGATheme.onAccent(scheme))
            Button("") { searchFocused = true }
                .keyboardShortcut("f", modifiers: .command)
                .frame(width: 0, height: 0)
                .hidden()
        }
        .padding(4)
        .vgaWindow()
    }

    private func activeNavBanner(_ maneuver: RouteManeuver) -> some View {
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text(maneuver.instruction).bold()
                Text("\(Int(maneuver.distanceMeters)) m · \(Int(navManager.speedMps * 3.6)) km/h")
                    .opacity(0.9)
            }
            Spacer()
            Button(navManager.voiceEnabled ? "SFX:ON" : "MUTE") {
                navManager.voiceEnabled.toggle()
            }
            .foregroundStyle(VGATheme.text(scheme))
            .frame(minWidth: 44, minHeight: 44)
            .vgaWindow()
            Button("END") { navManager.stopNavigation() }
                .foregroundStyle(VGATheme.text(scheme))
                .frame(minWidth: 48, minHeight: 44)
                .vgaWindow()
        }
        .padding(8)
        .background(VGATheme.accent(scheme))
        .foregroundStyle(VGATheme.onAccent(scheme))
        .vgaWindow()
    }

    private var resultsList: some View {
        VStack(spacing: 0) {
            ForEach(results) { place in
                Button {
                    selectedPlace = place
                    results = []
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(place.name).bold()
                        Text(place.subtitle).opacity(0.75)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    .padding(.horizontal, 8)
                }
                Divider()
            }
        }
        .vgaWindow()
    }

    private func placeSheet(_ place: Place) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(place.name.uppercased()).bold()
                Spacer()
                Button("X") { selectedPlace = nil }
                    .foregroundStyle(VGATheme.text(scheme))
                    .frame(width: 44, height: 44)
                    .vgaWindow()
            }
            .padding(.horizontal, 8)
            .background(VGATheme.accent(scheme))
            .foregroundStyle(VGATheme.onAccent(scheme))

            Text(place.subtitle).padding(.horizontal, 8)
            Text(String(format: "%.5f, %.5f", place.lat, place.lng))
                .monospacedDigit()
                .opacity(0.75)
                .padding(.horizontal, 8)

            HStack(spacing: 6) {
                ForEach(TravelMode.allCases) { mode in
                    Button(mode.label) { travelMode = mode }
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(travelMode == mode ? VGATheme.accent(scheme) : VGATheme.surface(scheme))
                        .foregroundStyle(travelMode == mode ? VGATheme.onAccent(scheme) : VGATheme.text(scheme))
                }
            }
            .padding(.horizontal, 8)

            HStack(spacing: 6) {
                Button(routeLoading ? "ROUTING..." : "START NAV") {
                    startRoute(to: place)
                }
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(VGATheme.accent(scheme))
                .foregroundStyle(VGATheme.onAccent(scheme))
                .keyboardShortcut("d", modifiers: .command)

                Button("SAVE") {
                    if !savedPlaces.contains(where: { $0.id == place.id }) {
                        savedPlaces.insert(place, at: 0)
                    }
                }
                .frame(minWidth: 64, minHeight: 44)
                .vgaWindow()
            }
            .padding([.horizontal, .bottom], 8)
        }
        .vgaWindow()
    }

    private var statusBar: some View {
        HStack {
            Text("BITMAPS.APP // \(activeStyle)")
            Spacer()
            Text("© OpenStreetMap · OpenMapTiles")
        }
        .font(.system(size: 10, design: .monospaced))
        .padding(.horizontal, 8)
        .frame(height: 24)
        .vgaWindow()
    }

    private func runSearch() {
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        Task {
            results = (try? await BitmapsAPI.shared.search(query: trimmed, near: navManager.currentLocation)) ?? []
        }
    }

    private func startRoute(to destination: Place) {
        routeLoading = true
        Task {
            defer { routeLoading = false }
            let startCoord: CLLocationCoordinate2D
            if let loc = navManager.currentLocation {
                startCoord = loc
            } else if let ip = await BitmapsAPI.shared.fetchIpGeolocation() {
                startCoord = ip
            } else {
                startCoord = CLLocationCoordinate2D(latitude: 42.3601, longitude: -71.0589)
            }
            let origin = Place(id: "origin", name: "Current Location", subtitle: "", lat: startCoord.latitude, lng: startCoord.longitude)
            if let route = try? await BitmapsAPI.shared.route(from: origin, to: destination, mode: travelMode) {
                navManager.startNavigation(route: route)
            }
        }
    }
}
