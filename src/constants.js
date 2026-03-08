// ─────────────────────────────────────────────────────────────────────────────
// PHYSICS CONSTANTS
// ─────────────────────────────────────────────────────────────────────────────
export const GM = 398600.4418;   // km³/s²
export const RE = 6371.0;        // km  Earth radius
export const J2 = 1.08263e-3;   // Earth oblateness
export const YR = 365.25*24*3600; // s per year
export const DEG = Math.PI/180;

export const SAT_COLORS = ['#00ffcc','#ff6644','#ffcc00','#aa66ff','#44aaff'];

export const LS_KEY = 'satscript_workspace_v3';

// ─────────────────────────────────────────────────────────────────────────────
// DEFAULT WORKSPACE FILES
// ─────────────────────────────────────────────────────────────────────────────
export const DEFAULT_FILES = {
"main.sat":`# SatScript v3 — Multi-Satellite Demo
import "modules/reaction_wheel.sat"
import "modules/thruster.sat"
import "modules/power_system.sat"
import "objects/command_handler.sat"

Config {
  drag: true
  j2: true
}

# --- Satellite Alpha (ISS-like LEO) ---
New Satellite "Alpha":
  altitude: 408
  inclination: 51.6
  raan: 0
  SensorCone {
    half_angle: 25
  }

# --- Satellite Beta (Sun-sync) ---
New Satellite "Beta":
  altitude: 550
  inclination: 97.6
  raan: 45
  SensorCone {
    half_angle: 18
  }

Simulate(1)

# --- Ground Stations ---
GroundStation KSC:
  lat = 28.573
  lon = -80.651
  elevation_min = 5
  on_los_loss = queue
  send "attitude_correct" to Alpha at 0.1yr data {"rpm": 100, "side": 1}
  send "telemetry_request" to Alpha every 0.08yr
  send "telemetry_request" to Beta every 0.1yr

GroundStation Svalbard:
  lat = 78.229
  lon = 15.407
  elevation_min = 3
  on_los_loss = drop
  send "attitude_correct" to Beta at 0.3yr data {"rpm": 90, "side": -1}
  send "boost" to Alpha at 0.6yr data {"deltav": 0.01}

GroundStation Tokyo:
  lat = 35.689
  lon = 139.692
  elevation_min = 8
  on_los_loss = queue
  send "power_draw" to Alpha every 0.15yr data {"watts": 5}

# --- Orbital Maneuver Plans ---
ManeuverTo "Alpha":
  to_alt = 600
  to_inc = 55
  note = "Raise Alpha to 600km and adjust inclination"

ManeuverTo "Beta":
  to_alt = 700
  note = "Raise Beta to higher sun-sync orbit"

# Messages targeting specific satellites
send_message("Alpha", "attitude_correct", 0.25, {rpm: 120, side: 1})
send_message("Alpha", "spin_sequence", 0.3, {steps: 5, base_rpm: 40})
send_message("Alpha", "boost", 0.5, {deltav: 0.02})
send_message("Alpha", "calibrate", 0.55, {})
send_message("Beta",  "attitude_correct", 0.4, {rpm: 80, side: -1})
send_message("Alpha", "attitude_correct", 0.75, {rpm: 60, side: -1})
`,

"modules/reaction_wheel.sat":`# Reaction Wheel Module
# Demonstrates: for loops, while, emit()

New Module ReactionWheel:
  spin(rpm, side)
    let delta = rpm * side * 0.001
    self.angle["yaw"]  += delta
    self.angle["roll"] += rpm * 0.0003
    self.rpm = rpm
    self.temp += rpm * 0.0002
    # Emit overheat warning back to satellite event system
    if self.temp > 5:
      emit("overheat", {"temp": self.temp, "rpm": self.rpm})

  spin_sequence(steps, base_rpm)
    # for loop over a range
    for i in range(steps):
      let scaled = base_rpm * (i + 1)
      self.angle["yaw"] += scaled * 0.0005
      self.rpm = scaled
    self.temp += steps * 0.001

  calibrate()
    # while loop with safety guard
    let tries = 0
    while self.temp > 2:
      self.temp -= 0.5
      tries += 1
    emit("calibrated", {"tries": tries, "final_temp": self.temp})

  despin()
    self.angle["yaw"] += 0
    self.rpm = 0

  get_rpm()
    self.rpm = self.rpm
`,

"modules/thruster.sat":`# Thruster Module
# Persistent state: self.fuel, self.burn_count

New Module Thruster:
  burn(deltav)
    if self.fuel > 0:
      self.v[x] += deltav
      self.v[y] += deltav * Math.sin(0.05)
      self.fuel -= Math.abs(deltav) * 20
      self.burn_count += 1
    self.fuel = Math.max(0, self.fuel)

  retro(deltav)
    if self.fuel > 0:
      self.v[x] -= deltav
      self.fuel -= Math.abs(deltav) * 20
    self.fuel = Math.max(0, self.fuel)

  normal(deltav)
    self.v[z] += deltav
    self.fuel -= Math.abs(deltav) * 10
    self.fuel = Math.max(0, self.fuel)
`,

"modules/power_system.sat":`# Power System Module
# Manages battery charge and solar power
# sunlit is automatically set by the eclipse detector

New Module PowerSystem:
  update(sunlit)
    if sunlit > 0:
      self.charge += 0.5
    self.charge -= 0.1
    self.charge = Math.max(0, Math.min(100, self.charge))

  draw(watts)
    self.charge -= watts * 0.01
    self.charge = Math.max(0, self.charge)
`,

"objects/command_handler.sat":`# Command Handler
# Routes incoming messages to modules

Create new object -> CommandHandler:
  add_event("attitude_correct", packet)
    ReactionWheel.spin(packet.rpm, packet.side)

  add_event("spin_sequence", packet)
    ReactionWheel.spin_sequence(packet.steps, packet.base_rpm)

  add_event("calibrate", packet)
    ReactionWheel.calibrate()

  add_event("boost", packet)
    Thruster.burn(packet.deltav)

  add_event("retro_burn", packet)
    Thruster.retro(packet.deltav)

  add_event("power_draw", packet)
    PowerSystem.draw(packet.watts)

  add_event("telemetry_request", packet)
    ReactionWheel.get_rpm()

  add_event("overheat", packet)
    ReactionWheel.despin()

  add_event("calibrated", packet)
    ReactionWheel.get_rpm()
`,
};