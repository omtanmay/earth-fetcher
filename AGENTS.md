# Project Engineering & 3D Web Design Rules

Whenever building, redesigning, or extending this web application:

1. **Apply `3d-motion-ui` Skill:** Read `C:\Users\domta\.gemini\config\skills\3d-motion-ui\SKILL.md` and follow its R3F + Framer Motion + Cozy Pop-Painterly + Igloo Spatial HUD conventions.
2. **Plan Before Coding:** Outline the component tree, color tokens, 3D geometry/shaders, and custom SVG illustrations cleanly before writing modules.
3. **Zero Broken Assets:** Generate all emblems, quantum energy-level diagrams, atmospheric icons, and procedural sound chimes inline (SVG + Web Audio API) so there are zero missing assets or 404s.
4. **Never Use Pure Black or Pure White:** Shadows and backgrounds stay rich midnight indigo (`#141733`, `#1E2347`, `#23254A`); highlights stay warm moon-cream (`#FFF9EF`, `#FFF6E5`, `#FFF5D6`).
5. **Build & Visual Verification:**
   - Run `npx tsc --noEmit` and `npm run build` to guarantee zero TypeScript or bundler errors.
   - Start the dev server and inspect the live page in a browser (checking console/WebGL errors, scroll/click/hover transitions, and layout fit across viewports) before finishing.
