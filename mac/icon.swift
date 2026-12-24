// Draws the app icon: the squirrel from the page, on the page's green, or on orange for the apps that `pnpm try` makes.
// Usage: swift icon.swift <folder.iconset> [trial]
import AppKit

let folder = URL(filePath: CommandLine.arguments[1])
let (dark, light) = CommandLine.arguments.last == "trial"
    ? (NSColor(red: 0.76, green: 0.33, blue: 0.06, alpha: 1), NSColor(red: 0.98, green: 0.71, blue: 0.33, alpha: 1))
    : (NSColor(red: 0.12, green: 0.44, blue: 0.36, alpha: 1), NSColor(red: 0.37, green: 0.76, blue: 0.65, alpha: 1))
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

func draw(_ pixels: Int) -> Data {
    let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels, bitsPerSample: 8, samplesPerPixel: 4,
        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    // Apple's icon grid: a 824 point tile in the middle of 1024.
    let unit = CGFloat(pixels) / 1024
    let tile = NSRect(x: 100 * unit, y: 100 * unit, width: 824 * unit, height: 824 * unit)
    let shape = NSBezierPath(roundedRect: tile, xRadius: 185 * unit, yRadius: 185 * unit)
    NSGradient(starting: dark, ending: light)!.draw(in: shape, angle: 90)
    let squirrel = NSAttributedString(string: "🐿️", attributes: [.font: NSFont.systemFont(ofSize: 560 * unit)])
    let size = squirrel.size()
    squirrel.draw(at: NSPoint(x: tile.midX - size.width / 2, y: tile.midY - size.height / 2))
    NSGraphicsContext.current?.flushGraphics()
    return bitmap.representation(using: .png, properties: [:])!
}

for size in [16, 32, 128, 256, 512] {
    try draw(size).write(to: folder.appending(path: "icon_\(size)x\(size).png"))
    try draw(size * 2).write(to: folder.appending(path: "icon_\(size)x\(size)@2x.png"))
}
