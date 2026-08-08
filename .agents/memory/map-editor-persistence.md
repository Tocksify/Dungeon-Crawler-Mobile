---
name: Map editor persistence
description: Durable behavior and constraints for the room roguelike's development map editor.
---

The room roguelike's map editor is intentionally available only through the Vite development build. It uses the uploaded 16px tileset sheets as a palette, stores each cell's sheet, tile coordinates, and wall flag, and writes the completed map to project JSON through a dev-server endpoint. The game loads that JSON on startup, while production keeps the saved map but does not expose editing controls.

**Why:** The user needs to design the actual playable room visually without shipping an editor to players, and the result must survive future dev-server runs instead of living only in browser state.

**How to apply:** Keep editor writes server-side and validate map dimensions/cell counts before saving. Treat wall metadata as gameplay collision data separate from the visual tile so any palette tile can be made blocking.