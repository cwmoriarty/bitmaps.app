// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BitmapsApp",
    platforms: [
        .iOS(.v17)
    ],
    products: [
        .library(name: "BitmapsApp", targets: ["BitmapsApp"])
    ],
    dependencies: [
        .package(url: "https://github.com/maplibre/maplibre-gl-native-distribution.git", from: "6.8.0"),
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", from: "11.0.0")
    ],
    targets: [
        .target(
            name: "BitmapsApp",
            dependencies: [
                .product(name: "MapLibre", package: "maplibre-gl-native-distribution"),
                .product(name: "FirebaseAuth", package: "firebase-ios-sdk"),
                .product(name: "FirebaseFirestore", package: "firebase-ios-sdk")
            ]
        )
    ]
)
