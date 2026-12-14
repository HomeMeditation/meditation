// Обкладинка для екрана блокування й Dynamic Island: золотий знак «Плей» із сяйвом на тлі теми.
// Запуск: swift tools/cover-art.swift public/icons/art-school.png "#3a1017" "#14090b"  (Онікс: art-onyx.png "#262626" "#121212")
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

func rgb(_ hex: String) -> CGColor {
    let v = UInt32(hex.dropFirst(hex.hasPrefix("#") ? 1 : 0), radix: 16)!
    return CGColor(srgbRed: CGFloat((v >> 16) & 255) / 255, green: CGFloat((v >> 8) & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
}

let args = CommandLine.arguments
let out = args[1], c0 = rgb(args[2]), c1 = rgb(args[3])
let S = 512
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
let ctx = CGContext(data: nil, width: S, height: S, bitsPerComponent: 8, bytesPerRow: 0, space: cs,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
// Система координат зверху вниз
ctx.translateBy(x: 0, y: CGFloat(S)); ctx.scaleBy(x: 1, y: -1)

// Тло: м'яке світло в центрі теми
let bg = CGGradient(colorsSpace: cs, colors: [c0, c1] as CFArray, locations: [0, 1])!
ctx.drawRadialGradient(bg, startCenter: CGPoint(x: 256, y: 236), startRadius: 0, endCenter: CGPoint(x: 256, y: 256), endRadius: 380, options: [.drawsAfterEndLocation])

// Знак «Плей»: трикутник із заокругленими кутами, трохи зсунутий праворуч (оптичний центр)
let path = CGMutablePath()
let h: CGFloat = 250, w: CGFloat = h * 0.88, cx: CGFloat = 256 + w * 0.08, r: CGFloat = 26
let a = CGPoint(x: cx - w / 2, y: 256 - h / 2), b = CGPoint(x: cx + w / 2, y: 256), c = CGPoint(x: cx - w / 2, y: 256 + h / 2)
path.move(to: CGPoint(x: (a.x + c.x) / 2, y: (a.y + c.y) / 2))
path.addArc(tangent1End: a, tangent2End: b, radius: r)
path.addArc(tangent1End: b, tangent2End: c, radius: r)
path.addArc(tangent1End: c, tangent2End: a, radius: r)
path.closeSubpath()

// Тепле сяйво навколо знака
ctx.saveGState()
ctx.setShadow(offset: .zero, blur: 46, color: CGColor(srgbRed: 216 / 255, green: 178 / 255, blue: 106 / 255, alpha: 0.45))
ctx.addPath(path); ctx.setFillColor(rgb("#d8b26a")); ctx.fillPath()
ctx.restoreGState()

// Золото з градієнтом (як смужка прогресу): світліше вгорі, глибше внизу
ctx.saveGState()
ctx.addPath(path); ctx.clip()
let gold = CGGradient(colorsSpace: cs, colors: [rgb("#f0d59c"), rgb("#d8b26a"), rgb("#a8823f")] as CFArray, locations: [0, 0.5, 1])!
ctx.drawLinearGradient(gold, start: CGPoint(x: 0, y: 131), end: CGPoint(x: 0, y: 381), options: [])
ctx.restoreGState()

let img = ctx.makeImage()!
let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: out) as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dst, img, nil)
CGImageDestinationFinalize(dst)
print("ok", out)
