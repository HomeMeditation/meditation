// Обкладинка для екрана блокування й Dynamic Island: три золоті ноти під спільним ребром на тлі теми.
// Запуск: swift tools/notes-art.swift public/icons/art-school.png "#3a1017" "#14090b"  (Онікс: art-onyx.png "#262626" "#121212")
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

// Ноти: три головки, штилі вгору, спільне похиле ребро
let path = CGMutablePath()
let heads: [(CGFloat, CGFloat)] = [(140, 366), (252, 344), (364, 386)]
let hw: CGFloat = 92, hh: CGFloat = 66, stem: CGFloat = 15
let beamTop: (CGFloat) -> CGFloat = { x in 132 - (x - 140) * 0.12 }   // ребро трохи піднімається праворуч
for (x, y) in heads {
    let t = CGAffineTransform(translationX: x, y: y).rotated(by: -0.38)
    path.addEllipse(in: CGRect(x: -hw / 2, y: -hh / 2, width: hw, height: hh), transform: t)
    let sx = x + hw / 2 - stem - 1.5
    let top = beamTop(sx) + 6   // штиль починається всередині ребра, щоб не стирчав над ним
    path.addRect(CGRect(x: sx, y: top, width: stem, height: y - top - 6))
}
let x0 = heads[0].0 + hw / 2 - stem - 1.5, x1 = heads[2].0 + hw / 2 - 1.5, beam: CGFloat = 40
path.move(to: CGPoint(x: x0, y: beamTop(x0)))
path.addLine(to: CGPoint(x: x1, y: beamTop(x1)))
path.addLine(to: CGPoint(x: x1, y: beamTop(x1) + beam))
path.addLine(to: CGPoint(x: x0, y: beamTop(x0) + beam))
path.closeSubpath()

// Тепле сяйво під нотами
ctx.saveGState()
ctx.setShadow(offset: .zero, blur: 46, color: CGColor(srgbRed: 216 / 255, green: 178 / 255, blue: 106 / 255, alpha: 0.45))
ctx.addPath(path); ctx.setFillColor(rgb("#d8b26a")); ctx.fillPath()
ctx.restoreGState()

// Золото з градієнтом (як смужка прогресу): світліше вгорі, глибше внизу
ctx.saveGState()
ctx.addPath(path); ctx.clip()
let gold = CGGradient(colorsSpace: cs, colors: [rgb("#f0d59c"), rgb("#d8b26a"), rgb("#a8823f")] as CFArray, locations: [0, 0.5, 1])!
ctx.drawLinearGradient(gold, start: CGPoint(x: 0, y: 110), end: CGPoint(x: 0, y: 420), options: [])
ctx.restoreGState()

let img = ctx.makeImage()!
let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: out) as CFURL, UTType.png.identifier as CFString, 1, nil)!
CGImageDestinationAddImage(dst, img, nil)
CGImageDestinationFinalize(dst)
print("ok", out)
