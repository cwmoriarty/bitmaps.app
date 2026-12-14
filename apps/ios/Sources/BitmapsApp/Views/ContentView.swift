import SwiftUI

public struct ContentView: View {
    @Environment(\.colorScheme) private var scheme
    @Environment(\.horizontalSizeClass) private var sizeClass

    @State private var query = ""
    @State private var results: [Place] = []
    @State private var selectedPlace: Place?
    @State private var travelMode: TravelMode = .driving
    @State private var activeStyle = "LIBERTY"

    public init() {}

    public var body: some View {
        Group {
            if sizeClass == .regular {
                // iPad split workstation layout
                HStack(spacing: 0) {
                    workstationPanel
                        .frame(width: 340)
                        .vgaWindow()
                    mapStage
                }
            } else {
                // iPhone full-screen map + floating VGA chrome
                ZStack(alignment: .top) {
                    mapStage
                    VStack(spacing: 8) {
                        searchBar
                        if !results.isEmpty {
                            resultsList
                        }
                        Spacer()
                        if let place = selectedPlace {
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
    }

    private var mapStage: some View {
        ZStack(alignment: .bottom) {
            MapContainerView()
                .ignoresSafeArea()
            statusBar
        }
    }

    private var workstationPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text("BITMAPS.APP // VGA-VEC")
                    .font(.system(.caption, design: .monospaced).bold())
                Spacer()
            }
            .padding(8)
            .background(VGATheme.accent(scheme))
            .foregroundStyle(VGATheme.onAccent(scheme))

            searchBar
            if !results.isEmpty {
                resultsList
            }
            if let place = selectedPlace {
                placeSheet(place)
            }
            Spacer()
        }
        .padding(10)
    }

    private var searchBar: some View {
        HStack(spacing: 6) {
            TextField("SEARCH PLACES...", text: $query)
                .textInputAutocapitalization(.never)
                .padding(.horizontal, 8)
                .frame(height: 36)
                .vgaInset()
                .onSubmit {
                    Task {
                        results = (try? await BitmapsAPI.shared.search(query: query)) ?? []
                    }
                }
            Button("GO") {
                Task {
                    results = (try? await BitmapsAPI.shared.search(query: query)) ?? []
                }
            }
            .frame(width: 44, height: 36)
            .background(VGATheme.accent(scheme))
            .foregroundStyle(VGATheme.onAccent(scheme))
        }
        .padding(4)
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
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(8)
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
                    .frame(width: 28, height: 28)
                    .vgaWindow()
            }
            .padding(8)
            .background(VGATheme.accent(scheme))
            .foregroundStyle(VGATheme.onAccent(scheme))

            Text(place.subtitle).padding(.horizontal, 8)
            Text(String(format: "%.5f, %.5f", place.lat, place.lng))
                .opacity(0.7)
                .padding(.horizontal, 8)

            HStack(spacing: 6) {
                ForEach(TravelMode.allCases) { mode in
                    Button(mode.label) { travelMode = mode }
                        .frame(maxWidth: .infinity, minHeight: 34)
                        .background(travelMode == mode ? VGATheme.accent(scheme) : VGATheme.surface(scheme))
                        .foregroundStyle(travelMode == mode ? VGATheme.onAccent(scheme) : VGATheme.text(scheme))
                }
            }
            .padding(8)
        }
        .vgaWindow()
    }

    private var statusBar: some View {
        HStack {
            Text("BITMAPS.APP // \(activeStyle)")
            Spacer()
            Text("© OpenStreetMap contributors")
        }
        .font(.system(size: 10, design: .monospaced))
        .padding(.horizontal, 8)
        .frame(height: 24)
        .vgaWindow()
    }
}
