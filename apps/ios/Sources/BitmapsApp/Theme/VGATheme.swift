import SwiftUI

public enum VGATheme {
    // cwmoriarty milkweed green accent
    public static func accent(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x74C69D) : Color(hex: 0x2D6A4F)
    }

    public static func onAccent(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x0C1F17) : .white
    }

    public static func surface(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x0D1410) : Color(hex: 0xD4D0C8)
    }

    public static func inset(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x080D0A) : .white
    }

    public static func bevelLight(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x355042) : .white
    }

    public static func bevelDark(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0x020503) : Color(hex: 0x404040)
    }

    public static func text(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: 0xD8F3DC) : .black
    }
}

public extension Color {
    init(hex: UInt32) {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b)
    }
}

public struct VGABevel: ViewModifier {
    @Environment(\.colorScheme) private var scheme
    public var insetStyle: Bool = false

    public func body(content: Content) -> some View {
        let topLeft = insetStyle ? VGATheme.bevelDark(scheme) : VGATheme.bevelLight(scheme)
        let bottomRight = insetStyle ? VGATheme.bevelLight(scheme) : VGATheme.bevelDark(scheme)

        return content
            .background(insetStyle ? VGATheme.inset(scheme) : VGATheme.surface(scheme))
            .overlay(
                VStack(spacing: 0) {
                    Rectangle().fill(topLeft).frame(height: 2)
                    Spacer()
                    Rectangle().fill(bottomRight).frame(height: 2)
                }
            )
            .overlay(
                HStack(spacing: 0) {
                    Rectangle().fill(topLeft).frame(width: 2)
                    Spacer()
                    Rectangle().fill(bottomRight).frame(width: 2)
                }
            )
    }
}

public extension View {
    func vgaWindow() -> some View {
        modifier(VGABevel(insetStyle: false))
    }

    func vgaInset() -> some View {
        modifier(VGABevel(insetStyle: true))
    }
}
