/* Inside Out Home Solutions — default job checklists (templates)
   Classic script, no build step. Loaded from index.html and by the node tests.

   HOW TO EDIT
   Easiest: in the app, Owner > Templates > pick one > edit. Edits made in the app
   are saved to the database and win over this file.
   In this file: each step is one string:  "PROOF | What to do | Tip (optional)"
     PROOF is one of:
       C      checkbox only
       P      photo required
       V      video required
       VV24   start video + end video; the end video unlocks 24 hours after the
              start (change 24 to any number of hours)
   Phase kinds: tools, protect, work, cleanup, walkout. When a job uses more than
   one template, the tools / protect / cleanup / walkout phases are merged and
   duplicate steps are dropped, so the crew only sees each one once.
   "includes" pulls in other templates (and can skip some of their phases).
*/
(function (root) {
  'use strict';

  // ── Shared phases ──────────────────────────────────────────────────────────
  var SHARED = {
    toolsBase: [
      'C | Job address, scope and homeowner notes reviewed in the app before leaving the shop',
      'C | Phone charged, extra battery pack in the truck',
      'C | First-aid kit, fire extinguisher, safety glasses, gloves, ear and dust protection (N95) in the truck'
    ],
    protectInterior: [
      'P | Room as found: wide shot from the doorway, then each wall and the floor | This is the "before" photo. It protects us from damage claims and is what the after photos are compared to.',
      'P | Existing damage noted: close-up of any scratches, stains, cracks or chips found before we start | Point at it with a finger or pen. If there is none, say so in the note.',
      'C | Homeowner asked to remove valuables, wall hangings and breakables from the work area',
      'P | Furniture moved out or grouped in the center and fully covered with plastic | No fabric showing. Tape plastic to itself, never to furniture.',
      'P | Floor covered wall to wall in the work area and along the path from the door (Ram Board or canvas drop cloths), seams and edges taped | Plastic alone on floors is slippery. Tape the seams so nothing slides or lets dust through.',
      'P | Cover plates removed and bagged, outlets, switches, vents, fixtures and trim masked | Put the screws in a labeled bag taped to the wall.',
      'P | Dust barrier (zip wall or plastic) sealing the doorway; HVAC returns and vents in the area covered | Do this for any demo or sanding. Turn the HVAC fan off or cover returns so dust does not spread through the house.'
    ],
    protectExterior: [
      'P | Property as found: every side of the house, driveway, walkways and landscaping in the work zone | Walk all the way around. These are the "before" photos.',
      'P | Existing damage noted: close-up of cracked concrete, broken screens, damaged plants, siding or gutters found before we start',
      'P | Plants, AC unit, pool, windows and walkways in the work zone covered or protected',
      'C | Homeowner asked to move vehicles, outdoor furniture and keep kids and pets out of the work zone',
      'P | Ladders on firm, level footing; extension ladders at a 4-to-1 angle and 3 ft past the landing | Never set a ladder on loose soil or a slope without leveling it.'
    ],
    cleanupInterior: [
      'P | All tape and masking removed cleanly, with no paint pulled off and no residue left | Pull tape at a sharp angle. Score the edge with a knife if the paint is thick.',
      'P | Debris bagged and out of the house; trailer or dumpster loaded',
      'P | Floors vacuumed (HEPA vac after drywall or sanding) and wiped; window sills and counters wiped down',
      'P | Furniture and belongings back where they were (match the "room as found" photo)',
      'C | Cover plates, vents and fixtures reinstalled; every outlet and switch in the room works',
      'C | Tools and leftover materials out of the house or stored where the homeowner said'
    ],
    cleanupExterior: [
      'P | Debris removed; beds and lawn raked clean; plant covers removed',
      'P | Driveway, walkways and patio blown or swept clean',
      'C | Tools and leftover materials loaded or stored where the homeowner said'
    ],
    walkout: [
      'P | After photos from the same spots and angles as the "as found" photos | Same angle and lighting so the owner can compare side by side. These also go on the website.',
      'V | Walk-through video of the finished work: slow pan, lights on, say what was done | 30 to 60 seconds is plenty.',
      'P | Leftover materials labeled (paint color and sheen, tile, flooring, room) and left where the homeowner wants',
      'C | Punch list from the walk-through added to the job as new steps, or none',
      'C | Homeowner walk-through done and they are happy (signature comes in a later version)'
    ]
  };

  function phase(kind, name, steps) { return { kind: kind, name: name, steps: steps }; }
  function tools(extra) { return phase('tools', 'Tools & materials', SHARED.toolsBase.concat(extra || [])); }
  function protectIn(extra) { return phase('protect', 'Protect the house', SHARED.protectInterior.concat(extra || [])); }
  function protectOut(extra) { return phase('protect', 'Protect the property', SHARED.protectExterior.concat(extra || [])); }
  function cleanIn(extra) { return phase('cleanup', 'Clean-up', SHARED.cleanupInterior.concat(extra || [])); }
  function cleanOut(extra) { return phase('cleanup', 'Clean-up', SHARED.cleanupExterior.concat(extra || [])); }
  function walkout(extra) { return phase('walkout', 'Walk-out', SHARED.walkout.concat(extra || [])); }

  var POWER_OFF = 'V | Power off at the breaker and verified dead with a tester at every outlet, switch and fixture we will touch | Show the tester on the circuit in the video. Label the breaker "do not turn on".';
  var WATER_OFF = 'P | Water shut off and supply lines capped; tested that nothing flows | Replace any shutoff valve that is seized or leaking (take a photo first).';
  var AS_BUILT = 'P | As-built photos of every open wall and ceiling with a tape measure in the shot, before anything gets covered | These show where every pipe, wire and blocking is. They save hours on future repairs.';
  var INSPECTION = 'P | Rough-in inspection passed: photo of the signed card or report (if a permit is required) | Never cover work before it has passed inspection.';

  var TEMPLATES = [
    // ── SMALL JOBS ───────────────────────────────────────────────────────────
    {
      id: 'drywall-patch', name: 'Drywall patch & paint', category: 'Small jobs',
      description: 'Holes, dings and water-damage patches, matched texture, wall repainted.',
      phases: [
        tools([
          'C | Patch materials: self-adhesive mesh patch for small holes, drywall scrap and backing strips for larger ones',
          'C | Utility knife, keyhole saw, drywall square, screw gun and 1-1/4" drywall screws',
          'C | Setting-type compound (20 or 45 min) for the first coat, lightweight topping compound for finish coats',
          'C | 6", 10" and 12" knives, mud pan, sanding sponge (120 to 150 grit), work light or flashlight',
          'C | Texture to match the wall (spray can or hopper and compressor), cardboard to test on',
          'P | Primer and paint: photo of the can labels showing the color code and sheen that match the wall | Confirm with the homeowner or their old can. The wrong sheen shows as a shiny or dull spot.',
          'C | Roller covers with the same nap as the original finish, brushes, tray, painter\'s tape'
        ]),
        protectIn(),
        phase('work', 'Patch', [
          'P | Damage as found: close-up with a tape measure showing the size',
          'P | Damage cut back to a clean square or rectangle, no loose paper or crumbled gypsum | Seal torn paper with primer or shellac before mudding or it will bubble.',
          'P | Backing installed for holes bigger than about 6", patch screwed in and sitting flush | The patch must sit flush or slightly below the wall, never sticking out.',
          'P | Coat 1: setting compound, tape or mesh fully embedded, no bubbles',
          'P | Coat 2: feathered 2 to 3 inches past coat 1 after coat 1 is hard',
          'P | Coat 3: feathered wide with a 10" to 12" knife after coat 2 is fully dry',
          'V | Sanded smooth: flashlight held flat against the wall, slow pan across the patch | No ridges, edges or shadows. This is the first thing homeowners notice.',
          'P | Texture tested on cardboard, then applied to match the surrounding wall (smooth, orange peel or knockdown)'
        ]),
        phase('work', 'Prime & paint', [
          'P | Patch and texture spot-primed | Raw compound soaks up paint differently and shows as a dull patch.',
          'P | Coat 1 on the whole wall, corner to corner (not just the patch) | Touching up only the patch almost always shows. Paint to the corners.',
          'P | Coat 2 after the recoat time on the can',
          'V | Side-light check of the wall: no flashing, missed spots, roller marks or lap lines'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'electrical-fixture', name: 'Light fixture or ceiling fan swap', category: 'Small jobs',
      description: 'Replace a light fixture or ceiling fan on an existing box.',
      phases: [
        tools([
          'C | Non-contact voltage tester and a multimeter',
          'C | Wire strippers, screwdrivers, nut driver, wire nuts or lever connectors, electrical tape',
          'C | Fan-rated box or brace if a fan is going where a light was',
          'P | New fixture or fan out of the box and checked for damage and missing parts against the parts list'
        ]),
        protectIn(),
        phase('work', 'Install', [
          POWER_OFF,
          'P | Old fixture removed; box and wiring as found (close-up) | Stop and call if wiring is scorched, aluminum, or has no ground.',
          'P | Box is secure and rated for the weight (fan-rated box or brace for any ceiling fan)',
          'P | Connections made: matching wires joined, connectors tight (tug test), ground connected',
          'P | Fixture or fan mounted level, canopy tight to the ceiling, no gaps',
          'V | Power back on: every light, fan speed, reverse and remote working; fan runs with no wobble'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'plumbing-fixture', name: 'Faucet, toilet or sink swap', category: 'Small jobs',
      description: 'Replace a faucet, toilet, sink or disposal on existing plumbing.',
      phases: [
        tools([
          'C | Basin wrench, adjustable wrenches, channel locks, bucket, towels',
          'C | New braided supply lines (never reuse old ones), plumber\'s putty or silicone as the fixture requires',
          'C | Toilet: new wax or foam ring, new closet bolts, shims',
          'P | New fixture out of the box, checked for damage and missing parts'
        ]),
        protectIn(),
        phase('work', 'Install', [
          WATER_OFF,
          'P | Old fixture removed; supply valves, drain and flange as found (close-up)',
          'P | Toilet: flange solid and at the right height; new ring and bolts; toilet set with no rock; bolts snug (not cracking the base)',
          'P | Faucet or sink: mounted tight, sealed as the maker says, new supply lines connected',
          'V | Water on and fixture run; dry paper towel held on every connection after 10 minutes, no drips | Check again before leaving.',
          'P | Caulk or seal finished neat (toilet base per local practice, sink rim, backsplash joint)'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'wood-rot', name: 'Exterior wood rot repair', category: 'Small jobs',
      description: 'Replace rotten trim, fascia or siding and fix what caused it.',
      phases: [
        tools([
          'C | Oscillating tool, circular saw, pry bar, screwdriver to probe wood',
          'C | Replacement wood or PVC trim matching the profile, galvanized or stainless nails and screws',
          'C | Exterior primer, exterior caulk, paint matched to the house'
        ]),
        protectOut(),
        phase('work', 'Repair', [
          'P | Rot found: probed with a screwdriver, edges of the soft wood marked',
          'P | Cause found and photographed (missing flashing, failed caulk, overflowing gutter, sprinkler hitting the wall) | If we do not fix the cause, it rots again.',
          'P | Cut back to solid wood on both ends',
          'P | Cause fixed (flashing added, gutter repaired, sprinkler head turned)',
          'P | Replacement wood primed on all six sides, including cut ends, before installing | Unprimed ends soak up water and rot first.',
          'P | Installed tight with galvanized or stainless fasteners, joints ready for caulk',
          'P | Caulked and painted to match'
        ]),
        cleanOut(), walkout()
      ]
    },

    // ── PAINTING & DRYWALL ───────────────────────────────────────────────────
    {
      id: 'interior-paint', name: 'Interior painting', category: 'Painting & drywall',
      description: 'Walls, ceilings, trim and doors.',
      phases: [
        tools([
          'P | Paint and primer can labels for every room: color code, sheen and product match the color schedule | Check every can before opening. Mix (box) multiple gallons of the same color together for an even color.',
          'C | Rollers (3/8" nap for smooth walls, 1/2" for textured), angled brushes, extension poles, trays',
          'C | Paintable caulk, spackle, putty knives, sanding sponges, stain-blocking primer',
          'C | Degreaser or TSP substitute for kitchens and bathrooms',
          'C | Drop cloths, plastic, painter\'s tape, ladders, work lights'
        ]),
        protectIn(),
        phase('work', 'Prep', [
          'P | Walls washed or degreased where needed (kitchens, bathrooms, hand marks around switches)',
          'P | Nail holes and dings filled and sanded smooth',
          'P | Cracks and gaps at trim caulked with a smooth, thin bead',
          'P | Stains (water, smoke, marker) spot-primed with stain-blocking primer | Water stains bleed through regular paint.',
          'P | Glossy surfaces scuff-sanded or deglossed so the new paint sticks'
        ]),
        phase('work', 'Paint', [
          'P | Ceilings first (if in scope), then walls, then trim and doors',
          'P | Cut-in lines straight at the ceiling, corners and trim: close-up | Cut and roll one wall at a time while the edge is wet to avoid lap marks.',
          'P | Walls coat 1',
          'P | Walls coat 2 after the recoat time on the can | Two coats is our standard. Big color changes may need primer first.',
          'P | Trim and doors painted, no drips or heavy brush marks, door edges done',
          'V | Side-light check of each wall: no flashing, missed spots, roller marks or lap lines'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'exterior-paint', name: 'Exterior painting', category: 'Painting & drywall',
      description: 'Siding, trim, fascia, soffit and doors.',
      phases: [
        tools([
          'P | Paint labels: exterior grade, color and sheen match what was sold',
          'C | Pressure washer, mildew cleaner, scrapers, sanders',
          'C | Wood filler or epoxy, exterior caulk (siliconized acrylic or elastomeric), exterior primer',
          'C | Brushes, rollers, sprayer and tips, masking film',
          'C | Ladders with standoffs, planks or scaffold; fall protection for two-story work'
        ]),
        protectOut(),
        phase('work', 'Prep', [
          'P | Weather checked: no rain in the forecast and temperatures within the range on the paint can for the whole dry time (screenshot) | Do not spray in wind; do not paint surfaces in hot direct sun if the label warns against it.',
          'P | Pressure washed at low pressure on wood and siding (no water forced behind the siding), mildew treated',
          'P | Surfaces fully dry before painting (usually 24 to 48 hours after washing)',
          'P | Loose and peeling paint scraped and sanded so edges are smooth',
          'P | Soft or rotten wood replaced or repaired (before and after photo) | Never paint over soft wood. Use the wood rot repair steps.',
          'P | Bare wood spot-primed with exterior primer',
          'P | Gaps caulked: trim joints, window and door casing, siding butt joints | Never caulk the bottom edge of lap siding or weep holes. That traps water.',
          'P | Windows, doors, lights, hardware and the roof edge masked'
        ]),
        phase('work', 'Paint', [
          'P | Body coat 1, back-rolled or back-brushed if sprayed',
          'P | Body coat 2',
          'P | Trim, fascia and soffit painted with clean lines',
          'P | Front door, garage door and shutters (if in scope)',
          'V | Walk-around video of each side of the house: full coverage, no misses, drips, or overspray on windows, roof or concrete'
        ]),
        cleanOut(), walkout()
      ]
    },
    {
      id: 'drywall-hang', name: 'Drywall hang, tape, float & texture', category: 'Painting & drywall',
      description: 'New or replaced drywall, finished and textured ready for paint.',
      phases: [
        tools([
          'P | Drywall board stamps: right thickness; moisture and mold-resistant board for bathrooms and laundry | Never regular drywall behind tile in a shower. That needs cement board or foam board.',
          'C | Screw gun, 1-1/4" drywall screws (coarse thread for wood studs), drywall lift for ceilings',
          'C | Drywall square, utility knife, rasp, keyhole saw or spiral saw',
          'C | Paper tape, corner bead, setting compound, all-purpose and topping compound',
          'C | Knives, corner trowels, mud pans, mixing paddle and drill',
          'C | Sanders, HEPA vac, texture hopper and compressor, ladders or baker scaffold'
        ]),
        protectIn(),
        phase('work', 'Before hanging', [
          'P | Framing straight and flat; blocking in place at board edges and for anything to be hung (TV, cabinets, grab bars) | Bowed studs show through finished drywall. Fix them now.',
          INSPECTION,
          'P | Insulation complete with no gaps or compressed spots',
          AS_BUILT
        ]),
        phase('work', 'Hang', [
          'P | Ceilings hung first, then walls with the top row first, boards tight to the ceiling',
          'P | Screws about every 12" on ceilings and 16" on walls, set just below the surface without tearing the paper',
          'P | Seams staggered and no seams lined up with the corners of doors and windows (L-shaped cuts around openings) | Seams at the corners of openings crack.',
          'P | Butt ends land on framing or are back-blocked; gaps over 1/8" filled with setting compound',
          'P | Openings for boxes cut clean, no blowouts around outlets or lights'
        ]),
        phase('work', 'Tape & float', [
          'P | Corner bead straight, plumb and fastened about every 8"',
          'P | Gaps and butt joints pre-filled with setting compound',
          'P | Tape coat: every seam and inside corner taped, no bubbles or dry tape',
          'P | Second coat feathered',
          'P | Third (finish) coat feathered wide',
          'V | Raking-light check of every wall and ceiling (flashlight flat to the surface): no ridges, crowned seams, or tape showing',
          'P | Sanded smooth and dust removed with a HEPA vac or damp wipe'
        ]),
        phase('work', 'Texture & prime', [
          'P | Texture sample on a scrap board held next to the existing texture and matched',
          'P | Texture applied evenly with a consistent pattern wall to wall',
          'P | New drywall primed (PVA drywall primer) | Bare mud and paper soak up paint differently and show through.'
        ]),
        cleanIn(), walkout()
      ]
    },

    // ── KITCHEN & BATH ───────────────────────────────────────────────────────
    {
      id: 'bath-remodel', name: 'Bathroom remodel', category: 'Kitchen & bath',
      description: 'Demo to studs, rough-in, waterproofed tile shower, vanity, fixtures.',
      phases: [
        tools([
          'C | Demo: pry bars, hammer, reciprocating saw, oscillating tool, shop vac, contractor bags',
          'C | Caps and fittings to cap supply lines',
          'C | Tile: wet saw, notched trowels sized to the tile, level, spacers or leveling clips, mixing paddle, buckets, sponges',
          'C | One complete waterproofing system (all parts from the same maker: membrane, corners, pipe seals, drain)',
          'C | Cement board or foam board, the right screws and washers, alkali-resistant mesh tape',
          'C | Thinset of the type the waterproofing maker requires, grout, silicone matched to the grout color',
          'P | Materials match the order and homeowner selections: vanity, top, tile, valve, trim, toilet, glass (photo of boxes and labels) | Catch wrong colors and missing parts BEFORE demo day.'
        ]),
        protectIn(),
        phase('work', 'Demo', [
          WATER_OFF,
          POWER_OFF,
          'P | Demo complete down to studs and subfloor as scoped',
          'P | Subfloor and framing checked for rot, mold, termite or water damage: close-up of anything found | Stop and call before covering it. It is a change order.',
          'P | Debris out and the room vacuumed'
        ]),
        phase('work', 'Rough-in', [
          'P | Blocking installed for grab bars, vanity, towel bars, niche, shower glass and the toilet paper holder',
          'P | Shower valve at the right height and set to the right depth for the finished wall (check the maker\'s depth marks): tape measure in shot | Wrong depth means the trim will not fit.',
          'P | Drain and supply locations match the vanity and toilet (toilet is usually 12" from the finished wall to the center of the drain): tape measure in shot',
          'P | Exhaust fan vented to the outside (not into the attic), lights and outlets in place, bathroom outlets GFCI-protected',
          'V | New supply connections under pressure with no leaks (video of each connection)',
          INSPECTION,
          AS_BUILT
        ]),
        phase('work', 'Shower pan & waterproofing', [
          'P | Shower floor slopes to the drain about 1/4" per foot: level on the floor in each direction',
          'P | Curb top, niche bottom and bench slope back toward the shower',
          'P | Backer board installed: screws about every 8", seams and corners treated as the system requires',
          'P | Waterproofing over every seam, corner, niche and pipe with the maker\'s preformed corners and seals, overlaps as the maker says | Kerdi, for example, needs 2" overlaps at seams.',
          'P | Liquid membrane only: thickness checked with a wet-film gauge (photo of the gauge) and the number of coats the maker requires',
          'VV24 | Flood test: drain plugged and shower filled to about 1" below the top of the curb, water line marked with tape. Start video now, end video after 24 hours showing the same water line and a dry floor or ceiling below | Any drop in water level is a leak. Do not tile until this passes.'
        ]),
        phase('work', 'Tile', [
          'P | Layout planned: centered, no slivers under half a tile at visible edges, first row level',
          'P | Thinset bag: right type for the waterproofing system, mixed and slaked as the bag says',
          'P | Coverage check: pull a freshly set tile and photo the back, 95% covered (wet areas) | Showers need 95% coverage; dry floors 80%. Back-butter large tiles.',
          'P | Lippage check: straightedge across the tile, no tile edges sticking up | Use leveling clips on large tile.',
          'P | Grout lines even, cuts clean around the valve, niche and fixtures',
          'P | Grouted, haze cleaned; silicone (not grout) in inside corners and where the walls meet the floor or tub | Grout in corners cracks.',
          'P | Floor tile flat and level, transition at the door finished'
        ]),
        phase('work', 'Fixtures & finish', [
          'P | Vanity level, screwed to the studs, top sealed to the wall',
          'P | Toilet set on a new ring, bolts snug, no rock',
          'V | Every fixture run: shower hot and cold, shower head and tub spout, sink, toilet flush and refill; then a video under the vanity showing no leaks',
          'P | Shower glass installed, sealed, door swings and closes without hitting',
          'P | Accessories (grab bars into blocking, towel bars, paper holder), mirror and lights installed level',
          'V | Exhaust fan running and pulling (tissue held to the grille), GFCI test button trips and resets'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'kitchen-remodel', name: 'Kitchen remodel', category: 'Kitchen & bath',
      description: 'Demo, rough-in, cabinets, countertops, appliances.',
      phases: [
        tools([
          'C | Demo tools, appliance dolly, moving blankets',
          'C | Laser level or 4 ft level, shims, cabinet screws, clamps, drill bits, hardware jig',
          'P | Cabinets counted against the order and checked for damage before install (photo of boxes and any damage) | Damaged boxes found on install day stop the job for weeks.',
          'P | Sink, faucet, disposal, appliances and hardware match the homeowner selections (photo of labels)'
        ]),
        protectIn([
          'P | Path for appliances protected: floors, door frames and corners',
          'C | Homeowner has a temporary kitchen set up and knows when water and power will be off'
        ]),
        phase('work', 'Demo & rough-in', [
          POWER_OFF,
          WATER_OFF,
          'P | Gas shut off and capped by a licensed pro (if there is gas)',
          'P | Demo complete; condition of walls, floor and subfloor photographed',
          'P | Blocking for wall cabinets, hood and anything heavy',
          'P | Plumbing rough-in: sink drain and supplies, dishwasher supply, ice maker line, tape measure in shot',
          'P | Electrical rough-in: dedicated circuits for appliances, countertop outlets GFCI-protected and spaced so no spot on the counter is more than 24" from an outlet | Confirm with local code.',
          'P | Range hood ducted to the outside, the right size, joints sealed',
          INSPECTION,
          AS_BUILT
        ]),
        phase('work', 'Cabinets', [
          'P | High point of the floor found and a level line marked for the base cabinets (laser in shot)',
          'P | Base cabinets level and plumb, shimmed, screwed into studs and to each other',
          'P | Wall cabinets level, screwed into studs (never just drywall), faces flush with each other',
          'V | Every door and drawer opened and closed: gaps even, soft-close working, nothing rubbing',
          'P | Fillers and scribes tight to the walls; crown and light rail joints tight'
        ]),
        phase('work', 'Countertops', [
          'C | Countertops templated only after all cabinets are installed and level',
          'P | Seams tight, flush and color-matched; overhangs even',
          'P | Sink clips tight, sink sealed; cooktop cutout to spec',
          'P | Backsplash done (see the backsplash steps) and silicone at the counter-to-wall joint'
        ]),
        phase('work', 'Appliances & fixtures', [
          'P | Dishwasher screwed to the cabinet, level, drain hose with a high loop (or air gap where required)',
          'V | Faucet, sink, disposal and dishwasher run, then a dry paper towel on every connection under the sink, no drips',
          'P | Range anti-tip bracket installed | Required by every maker. Tip-overs injure children.',
          'V | Every appliance powered on and working: burners, oven heats, fridge cools, hood fan and light, microwave',
          'P | Cabinet hardware installed straight and lined up (use a jig)'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'backsplash', name: 'Tile backsplash', category: 'Kitchen & bath',
      description: 'Kitchen or bar backsplash tile.',
      phases: [
        tools([
          'C | Wet saw or tile cutter, nippers, notched trowel sized for the tile, spacers, level',
          'C | Thinset or adhesive the tile maker allows, grout, silicone matched to the grout, sponges, buckets',
          'C | Outlet box extenders',
          'P | Tile and grout labels match the homeowner selection; tile from the same lot'
        ]),
        protectIn([
          'P | Countertop covered with cardboard or Ram Board; sink and cooktop covered'
        ]),
        phase('work', 'Tile', [
          POWER_OFF,
          'P | Wall clean, flat and solid (no grease, wallpaper or loose paint)',
          'P | Layout centered on the focal point (range or sink), level start line',
          'P | Box extenders installed so cover plates sit flat on the tile',
          'P | Coverage check: pull a tile and photo the back',
          'P | Spacing even, cuts clean around outlets and windows',
          'P | Grouted and haze cleaned; silicone (not grout) at the counter joint and inside corners',
          'V | Power on: cover plates on and flush, GFCI outlets test and reset'
        ]),
        cleanIn(), walkout()
      ]
    },

    // ── FLOORING & TRIM ──────────────────────────────────────────────────────
    {
      id: 'lvp-flooring', name: 'Flooring: LVP or laminate', category: 'Flooring & trim',
      description: 'Floating click-lock vinyl plank or laminate.',
      phases: [
        tools([
          'C | Tapping block, pull bar, spacers, miter saw, utility knife, jamb saw',
          'C | Moisture meter and a 6 to 10 ft straightedge',
          'C | Underlayment or vapor barrier if the maker requires it, transitions, shoe molding',
          'P | Boxes all from the same lot, count matches square footage plus about 10% waste | Different lots can be different colors.'
        ]),
        protectIn(),
        phase('work', 'Prep', [
          'P | Boxes acclimated in the rooms for the time the maker says (often 48 hours)',
          'P | Old flooring and baseboards removed (baseboards labeled by wall if reused)',
          'P | Moisture test on the slab or subfloor: photo of the meter reading | Over the maker\'s limit means stop and call.',
          'V | Flatness check with the straightedge across the floor, dips and humps marked | Most plank floors need about 3/16" in 10 ft. Check the box.',
          'P | Low spots filled with patch or self-leveler, high spots ground down',
          'P | Door jambs and casing undercut so the flooring slides under'
        ]),
        phase('work', 'Install', [
          'P | Layout: first row straight off a string line, last row planned wider than about 2"',
          'P | Expansion gap at every wall and fixed object (cabinets, island, door jambs), size per the maker (often 1/4" to 3/8") | Planks touching walls buckle in Houston humidity.',
          'P | End joints staggered at least 6" (or per the maker), no stair-step or H patterns',
          'P | Every plank fully locked: close-up of the joints, no gaps or peaked seams',
          'P | Transitions at doorways and other floors installed and secure',
          'P | Baseboard and shoe reinstalled, nailed to the wall (not the floor), caulked and touched up',
          'V | Walk the whole floor: no hollow spots, clicking, or bounce'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'tile-floor', name: 'Flooring: tile', category: 'Flooring & trim',
      description: 'Ceramic or porcelain floor tile.',
      phases: [
        tools([
          'C | Wet saw, notched trowels sized to the tile, leveling system, mixing paddle and drill',
          'C | Thinset (large-format mortar for big tile), grout, silicone, uncoupling membrane or cement board',
          'C | Straightedge, level, chalk line, sponges and buckets',
          'P | Tile and grout labels match the selection; tile from the same lot'
        ]),
        protectIn(),
        phase('work', 'Prep', [
          'P | Old flooring removed',
          'P | Subfloor checked: wood subfloor extra-screwed with no bounce; slab cracks marked',
          'V | Flatness check with a straightedge, dips and humps marked | Tile with a side over 15" needs a very flat floor (about 1/8" in 10 ft).',
          'P | Uncoupling membrane or backer board installed as the maker says (seams, screws, full thinset coverage)',
          'P | Movement joints planned at the walls and about every 20 to 25 ft, and over any slab control joints'
        ]),
        phase('work', 'Tile', [
          'P | Layout centered, square start line, no slivers at doorways',
          'P | Coverage check: pull a tile and photo the back, at least 80% (95% in wet areas or outside)',
          'P | Lippage check with a straightedge across the tile',
          'P | Grout joints even; edges at walls left open for silicone, not grout',
          'P | Grouted, haze removed, grout sealed if it needs sealing',
          'P | Transitions and baseboards back on'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'trim-doors', name: 'Interior trim & doors', category: 'Flooring & trim',
      description: 'Baseboard, casing, crown, interior doors.',
      phases: [
        tools([
          'C | Miter saw, 15/16-gauge and 18-gauge nailers, compressor, coping saw',
          'C | Level, shims, wood filler, paintable caulk, sanding sponge',
          'P | Trim profiles and doors match the order (photo of labels)'
        ]),
        protectIn(),
        phase('work', 'Doors', [
          'P | Door frame plumb, level and square, shimmed at the hinges and the strike',
          'P | Even gap around the door (about 1/8") and enough clearance at the bottom for the flooring and rugs',
          'V | Every door swings without rubbing, latches, and stays where you leave it'
        ]),
        phase('work', 'Trim', [
          'P | Baseboard: tight miters or coped inside corners, splices land on studs',
          'P | Casing reveal even all the way around (about 3/16"), corners tight',
          'P | Crown (if in scope): tight joints, no gaps at the ceiling',
          'P | Nail holes filled, joints caulked, ready for paint',
          'P | Door hardware installed and lined up'
        ]),
        cleanIn(), walkout()
      ]
    },

    // ── ROOFING & EXTERIOR ───────────────────────────────────────────────────
    {
      id: 'roof-replacement', name: 'Roof replacement (asphalt shingles)', category: 'Roofing & exterior',
      description: 'Tear-off, deck repair, underlayment, shingles, flashing, vents.',
      phases: [
        tools([
          'P | Fall protection: harnesses, roof anchors and ropes. Photo of anchors installed and crew tied off | Required for roof work. No exceptions.',
          'C | Tear-off shovels, pry bars, coil nailers set to the right depth, compressor, hoses',
          'C | Magnetic sweeper, tarps, plywood for the driveway under the dumpster',
          'P | Materials match the order: shingle brand, color and lot; underlayment; ice and water shield; drip edge; starter; ridge cap; vents; pipe boots; nail length'
        ]),
        protectOut([
          'P | Inside ceilings checked for existing stains and cracks before we start',
          'P | Tarps over landscaping, AC unit and pool; dumpster on boards to protect the driveway',
          'C | Homeowner told to cover items in the attic near work areas (dust and nail points come through)'
        ]),
        phase('work', 'Tear-off & deck', [
          'P | Tear-off down to the decking, all old nails pulled or driven flush',
          'V | Deck walk: close-ups of any soft, rotten or delaminated spots | Every sheet replaced gets a photo. It is usually billed per sheet.',
          'P | Bad decking replaced and nailed to the rafters, gaps and clips as required',
          'P | End of each day: roof dried in or tarped before leaving | Weather moves fast in Houston. Never leave it open.'
        ]),
        phase('work', 'Dry-in', [
          'P | Drip edge at the eaves installed under the underlayment | Eaves: drip edge goes under. Rakes: drip edge goes over.',
          'P | Ice and water shield in valleys and around every penetration (and eaves if local code requires)',
          'P | Synthetic underlayment lapped as the maker says, fastened with cap nails',
          'P | Drip edge on the rakes installed over the underlayment'
        ]),
        phase('work', 'Shingles & flashing', [
          'P | Starter strip at eaves and rakes with the right overhang',
          'P | Nailing: close-up of an open course showing nails in the nail line, flush (not overdriven or crooked), the right count per shingle (6 in high-wind areas) | Bad nailing is the top cause of blow-offs and denied warranties.',
          'P | Courses straight on chalk lines, exposure and offset even',
          'P | Valleys clean, shingles in a cut valley trimmed back from the center',
          'P | Step flashing at every course along walls, kick-out flashing where the roof edge meets a wall | Missing kick-out flashing is a top cause of rotted walls.',
          'P | New pipe boots, vents and chimney flashing installed and sealed',
          'P | Ridge vent cut open and installed; soffit intake vents clear',
          'P | Ridge cap installed with nails covered'
        ]),
        cleanOut([
          'V | Magnetic sweep of the yard, driveway, beds and street: video of the pass',
          'P | Gutters cleared of debris and granules',
          'P | Dumpster gone, driveway clean, no marks from it'
        ]),
        walkout(['P | Photo of every finished roof plane from a ladder or drone'])
      ]
    },
    {
      id: 'roof-repair', name: 'Roof repair / leak', category: 'Roofing & exterior',
      description: 'Find and fix the cause of a leak or storm damage.',
      phases: [
        tools([
          'P | Fall protection set up and crew tied off',
          'C | Flat bar, hammer, roofing nails, roofing sealant, flashing, pipe boots, underlayment patch',
          'P | Replacement shingles match the roof: brand, color and style'
        ]),
        protectOut(),
        phase('work', 'Repair', [
          'P | Leak inside: ceiling stain photographed and its spot measured from two walls',
          'P | Cause found on the roof: close-up (flashing, pipe boot, missing or cracked shingles, nail pops) | Fix the cause, not just the stain.',
          'P | Damaged shingles removed, underlayment patched, flashing or boot replaced',
          'P | New shingles nailed in the nail line, sealed down (hand-seal in cool weather)',
          'V | Water test: hose run on the repair area, starting low and working up, while someone checks the attic or ceiling below'
        ]),
        cleanOut(), walkout()
      ]
    },
    {
      id: 'gutters', name: 'Gutters & gutter guards', category: 'Roofing & exterior',
      description: 'New gutters, downspouts and guards.',
      phases: [
        tools([
          'C | Ladders with standoffs, crimper, rivet gun, sealant, hanger screws',
          'P | Gutter, downspout and guard color and size match the order'
        ]),
        protectOut(),
        phase('work', 'Install', [
          'P | Old gutters off; fascia checked and any rot replaced (photo)',
          'P | Slope toward the downspouts about 1/4" per 10 ft: level in shot',
          'P | Hangers about every 24" (closer in heavy-rain areas), screwed into the fascia and rafter tails',
          'P | Seams, end caps and outlets sealed',
          'P | Downspouts secured; extensions or splash blocks carry water away from the foundation',
          'P | Guards installed fully, tucked as the maker says without lifting shingles or breaking their seal',
          'V | Water test: hose at the high end; water flows to the downspout with no leaks or standing water'
        ]),
        cleanOut(), walkout()
      ]
    },

    // ── OUTDOOR ──────────────────────────────────────────────────────────────
    {
      id: 'landscape-hardscape', name: 'Landscaping, pavers & irrigation', category: 'Outdoor',
      description: 'Paver patio or walkway, beds and planting, sprinklers.',
      phases: [
        tools([
          'C | Shovels, plate compactor, screed rails, string line, levels, saw with diamond blade',
          'C | Edge restraint and spikes, polymeric sand, geotextile fabric',
          'P | Pavers, base gravel, sand, plants and mulch match the plan and quantities'
        ]),
        protectOut([
          'P | 811 called before digging: photo of the ticket number and the utility flags in place | Required by law before any digging.'
        ]),
        phase('work', 'Patio or walkway', [
          'P | Layout marked; slope planned away from the house (about 1/8" to 1/4" per foot)',
          'P | Excavation depth measured for base, sand and paver (tape in shot)',
          'P | Geotextile fabric down on clay or soft soil',
          'V | Base gravel placed in about 2" lifts, each lift compacted with the plate compactor',
          'P | Base slope checked with string lines',
          'P | Bedding sand screeded about 1" deep',
          'P | Pavers laid straight to a string line, cuts clean, edge restraint spiked',
          'P | Compacted, polymeric sand swept in and activated as the bag says',
          'V | Hose test: water runs away from the house, no puddles'
        ]),
        phase('work', 'Beds & planting', [
          'P | Beds edged and soil amended',
          'P | Plants set out in their pots per the plan before digging',
          'P | Planted at the right depth (top of the root ball at grade), watered in',
          'P | Mulch 2" to 3" deep, kept off trunks and stems'
        ]),
        phase('work', 'Irrigation', [
          'P | Trenches and lines before backfill',
          'V | Each zone running: full coverage, no spraying the house, windows or walkways, no leaks',
          'P | Controller programmed and the homeowner shown how to use it'
        ]),
        cleanOut(), walkout()
      ]
    },
    {
      id: 'pool-build', name: 'Pool build (sub oversight)', category: 'Outdoor',
      description: 'Milestones to check when a pool sub is building.',
      phases: [
        tools([
          'P | Approved plan and permit posted on site'
        ]),
        protectOut([
          'P | 811 called before digging: ticket number and flags in place',
          'P | Access route for equipment protected (plywood or mats over lawn and driveway)'
        ]),
        phase('work', 'Milestones', [
          'P | Layout and dig match the approved plan: size, depth and distance from the house and property lines (tape in shot)',
          'P | Steel inspection passed: rebar spacing and chairs, photo of the card',
          'VV1 | Plumbing pressure test: gauge reading at the start, and again at the end of the hold time | Hold time is set by the sub or inspector. Any pressure drop is a leak.',
          'P | Bonding inspection passed: photo of the card',
          'P | Gunite or shotcrete shot to the planned thickness; cured with water as the sub schedules',
          'P | Tile line and coping straight and level, grout lines even',
          'P | Deck slopes away from the pool, expansion joint at the coping',
          'P | Plaster or finish smooth with no stains or rough spots',
          'V | Equipment running: pump, filter, heater, lights, automation; no leaks at the equipment pad',
          'P | Safety: barrier or fence, self-closing and self-latching gates, alarms as code requires'
        ]),
        cleanOut(), walkout()
      ]
    },

    // ── BIG PROJECTS ─────────────────────────────────────────────────────────
    {
      id: 'whole-home', name: 'Whole-home remodel (start here)', category: 'Big projects',
      description: 'Planning and final steps for a whole-home job. Add the room templates you need when you create the job.',
      phases: [
        tools([
          'P | Selections sheet confirmed with the homeowner (paint, tile, flooring, fixtures, cabinets)'
        ]),
        protectIn([
          'V | Walk-through video of the whole house before we start, every room',
          'P | Permits posted where the inspector can see them'
        ]),
        phase('work', 'Final', [
          'P | All final inspections passed: photo of each card',
          'C | Every room template on this job complete'
        ]),
        cleanIn(), walkout()
      ]
    },
    {
      id: 'new-construction', name: 'New construction (whole house)', category: 'Big projects',
      description: 'Slab to keys. Pulls in the roofing, drywall, trim and paint steps.',
      includes: [
        { id: 'roof-replacement', skip: ['Tear-off & deck'] },
        { id: 'drywall-hang', skip: ['Before hanging'] },
        { id: 'trim-doors' },
        { id: 'interior-paint' }
      ],
      phases: [
        tools([
          'P | Approved plans and permit on site'
        ]),
        protectOut([
          'P | 811 called before digging: ticket number and flags in place',
          'P | Silt fence and construction entrance in place if required'
        ]),
        phase('work', 'Site & foundation', [
          'P | Lot staked by the surveyor; setbacks match the plat (tape in shot)',
          'P | Plumbing under the slab tested and inspected: photo of the card',
          'P | Forms, vapor barrier, rebar or post-tension cables and chairs in place; foundation inspection passed (card)',
          'P | Termite pretreatment done: photo of the certificate',
          'P | Pour day: concrete delivery tickets (mix and time) photographed',
          'P | Slab cured; anchor bolts and hold-downs in the right spots'
        ]),
        phase('work', 'Framing', [
          'P | Walls plumb and straight, headers over every opening, top plates lapped',
          'P | Sheathing nailed to the schedule; hurricane straps and hold-downs installed (close-ups)',
          'P | Trusses set per the layout, bracing and clips installed',
          'P | Windows flashed: sill pan, flashing tape lapped like shingles (top over sides over bottom) | Wrong-way laps send water into the wall.',
          'P | House wrap lapped like shingles, seams taped',
          'P | Framing inspection passed: photo of the card'
        ]),
        phase('work', 'MEP rough-in', [
          'P | Plumbing rough-in done and tested',
          'P | Electrical rough-in: boxes, wire, panel',
          'P | HVAC rough-in: ducts supported and every joint sealed with mastic',
          INSPECTION,
          AS_BUILT
        ]),
        phase('work', 'Insulation', [
          'P | Insulation installed with no gaps or squished spots; R-value tags photographed',
          'P | Insulation or energy inspection passed: photo of the card'
        ]),
        phase('work', 'Exterior finish', [
          'P | Siding or brick per the maker: clearance above the ground and the roof, flashing at windows and doors',
          'P | Final grade slopes away from the foundation (about 6" of fall in the first 10 ft)'
        ]),
        phase('work', 'Final', [
          'P | Final inspections passed and certificate of occupancy: photo',
          'C | Punch list complete'
        ]),
        cleanIn(), walkout()
      ]
    }
  ];

  root.IO_TEMPLATES = TEMPLATES;
  if (typeof module !== 'undefined' && module.exports) module.exports = TEMPLATES;
})(typeof window !== 'undefined' ? window : globalThis);
