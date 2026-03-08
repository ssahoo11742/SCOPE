import { GM, RE, J2 } from '../constants.js';

// ─────────────────────────────────────────────────────────────────────────────
// DERIVATIVES — gravitational acceleration with optional J2 and drag
// ─────────────────────────────────────────────────────────────────────────────
export function derivatives(pos, vel, cfg) {
  const [x, y, z] = pos;
  const r = Math.sqrt(x*x + y*y + z*z);
  if (r < RE) return [[0,0,0],[0,0,0]];

  const r3 = r*r*r, r5 = r3*r*r;

  // Point-mass gravity
  let ax = -GM*x/r3, ay = -GM*y/r3, az = -GM*z/r3;

  // J2 oblateness perturbation
  if (cfg.j2) {
    const k = 1.5*J2*GM*RE*RE/r5;
    const zr2 = 5*z*z/(r*r);
    ax += k*x*(zr2-1);
    ay += k*y*(zr2-1);
    az += k*z*(zr2-3);
  }

  // Atmospheric drag — exponential density model (LEO only)
  if (cfg.drag) {
    const alt = r - RE;
    if (alt < 1000) {
      const H    = alt<200 ? 8.5 : alt<400 ? 7.5 : alt<600 ? 8.0 : alt<800 ? 9.0 : 10.0;
      const rho0 = alt<200 ? 1.225e-3 : alt<400 ? 5e-7 : alt<600 ? 1e-8 : alt<800 ? 2e-10 : 5e-12;
      const base = alt<200 ? 0 : alt<400 ? 200 : alt<600 ? 400 : alt<800 ? 600 : 800;
      const rho  = rho0 * Math.exp(-(alt - base) / H);
      const Cd=2.2, A=0.01, m=500;
      const v = Math.sqrt(vel[0]**2 + vel[1]**2 + vel[2]**2);
      const D = -0.5*rho*Cd*(A/m)*v;
      ax += D*vel[0]; ay += D*vel[1]; az += D*vel[2];
    }
  }

  return [vel, [ax, ay, az]];
}

// ─────────────────────────────────────────────────────────────────────────────
// RK4 STEP
// ─────────────────────────────────────────────────────────────────────────────
export function rk4Step(pos, vel, dt, cfg) {
  const add3 = (a, b, s=1) => [a[0]+b[0]*s, a[1]+b[1]*s, a[2]+b[2]*s];

  const [dp1, dv1] = derivatives(pos, vel, cfg);
  const [dp2, dv2] = derivatives(add3(pos, dp1, dt/2), add3(vel, dv1, dt/2), cfg);
  const [dp3, dv3] = derivatives(add3(pos, dp2, dt/2), add3(vel, dv2, dt/2), cfg);
  const [dp4, dv4] = derivatives(add3(pos, dp3, dt),   add3(vel, dv3, dt),   cfg);

  return [
    pos.map((_, i) => pos[i] + (dp1[i]+2*dp2[i]+2*dp3[i]+dp4[i])*dt/6),
    vel.map((_, i) => vel[i] + (dv1[i]+2*dv2[i]+2*dv3[i]+dv4[i])*dt/6),
  ];
}