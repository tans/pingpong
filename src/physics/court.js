(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./vendor/cannon'));
  else root.PingpongCourt = make(root.PingpongCannon);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Cannon) {
  'use strict';

  const {Body, Box, ContactMaterial, ConvexPolyhedron, Material, Plane, Quaternion, Sphere, Vec3, World} = Cannon;
  const GRAVITY = 9.81;
  const BALL_MASS = 0.0027;
  const BALL_GROUP = 1;
  const SURFACE_GROUP = 2;
  const STEP_MS = 1000 / 240;
  const MAX_TRAVEL_METERS = 0.005;
  const MAX_BALL_SPEED = 20;
  const COURT = Object.freeze({
    halfWidth: 1.525 / 2, halfLength: 2.74 / 2, tableThickness: 0.025, floor: -0.76,
    netHeight: 0.1525, netHalfWidth: 1.525 / 2 + 0.1525, netHalfThickness: 0.004,
    radius: 0.02, bladeHalfWidth: 0.078, bladeHalfHeight: 0.086, bladeHalfThickness: 0.0045
  });

  const bladeRing = Array.from({length: 20}, (_, index) => {
    const angle = index * 2 * Math.PI / 20;
    return [COURT.bladeHalfWidth * Math.cos(angle), COURT.bladeHalfHeight * Math.sin(angle)];
  });

  function bladeShape() {
    const count = bladeRing.length;
    const front = bladeRing.map(([x, y]) => new Vec3(x, y, COURT.bladeHalfThickness));
    const back = bladeRing.map(([x, y]) => new Vec3(x, y, -COURT.bladeHalfThickness));
    const rim = bladeRing.map((_, i) => [i + count, (i + 1) % count + count, (i + 1) % count, i]);
    const faces = [bladeRing.map((_, i) => i), bladeRing.map((_, i) => 2 * count - i - 1), ...rim];
    return new ConvexPolyhedron({vertices: [...front, ...back], faces});
  }

  function fromMatrix([[a, b, c], [d, e, f], [g, h, i]]) {
    const trace = a + e + i;
    if (trace > 0) {
      const scale = 2 * Math.sqrt(1 + trace);
      return [(h - f) / scale, (c - g) / scale, (d - b) / scale, scale / 4];
    }
    if (a > e && a > i) {
      const scale = 2 * Math.sqrt(1 + a - e - i);
      return [scale / 4, (b + d) / scale, (c + g) / scale, (h - f) / scale];
    }
    if (e > i) {
      const scale = 2 * Math.sqrt(1 + e - a - i);
      return [(b + d) / scale, scale / 4, (f + h) / scale, (c - g) / scale];
    }
    const scale = 2 * Math.sqrt(1 + i - a - e);
    return [(c + g) / scale, (f + h) / scale, scale / 4, (d - b) / scale];
  }

  function bladeOutline(position, rotation) {
    const q = new Quaternion(...rotation);
    function corners(points, offset) {
      return points.map(([x, y]) => {
        const v = q.vmult(new Vec3(x, y, offset));
        return [position[0] + v.x, position[1] + v.y, position[2] + v.z];
      });
    }
    const handle = [[-0.018, -0.063], [0.018, -0.063], [0.018, -0.173], [-0.018, -0.173]];
    return {center: position, front: corners(bladeRing, COURT.bladeHalfThickness), back: corners(bladeRing, -COURT.bladeHalfThickness),
      handle: corners(handle, 0), frontVisible: q.vmult(new Vec3(0, 0, 1)).z >= 0};
  }

  function createCourt() {
    const world = new World({gravity: new Vec3(0, -GRAVITY, 0), allowSleep: false});
    world.solver.iterations = 10;
    const ballMaterial = new Material('ball');
    const ball = new Body({mass: BALL_MASS, shape: new Sphere(COURT.radius), material: ballMaterial,
      linearDamping: 0, angularDamping: 0.11, collisionFilterGroup: BALL_GROUP, collisionFilterMask: SURFACE_GROUP});
    world.addBody(ball);
    const names = new Map();

    function surface(name, shape, position, restitution, friction, type = Body.STATIC) {
      const material = new Material(name);
      const body = new Body({type, mass: 0, shape, material, position: new Vec3(...position),
        collisionFilterGroup: SURFACE_GROUP, collisionFilterMask: BALL_GROUP});
      names.set(body.id, name);
      world.addBody(body);
      world.addContactMaterial(new ContactMaterial(ballMaterial, material, {
        friction, restitution, contactEquationStiffness: 1e7, contactEquationRelaxation: 12
      }));
      return body;
    }

    const {halfWidth, halfLength, tableThickness, netHalfWidth, netHeight, netHalfThickness, floor} = COURT;
    surface('table', new Box(new Vec3(halfWidth, tableThickness / 2, halfLength)), [0, -tableThickness / 2, 0], 0.887, 0.18);
    surface('net', new Box(new Vec3(netHalfWidth, netHeight / 2, netHalfThickness)), [0, netHeight / 2, 0], 0.16, 0.18);
    surface('floor', new Plane(), [0, floor, 0], 0.4, 0.26).quaternion.setFromAxisAngle(new Vec3(1, 0, 0), -Math.PI / 2);
    const blade = bladeShape();
    const paddle = surface('paddle', blade, [0, 0, 0], 0.82, 0.75, Body.KINEMATIC);
    const opponent = surface('opponent', blade, [0, 0, 0], 0.57, 0.28, Body.KINEMATIC);
    const air = new Vec3();

    function restore({position, velocity, spin}) {
      ball.position.set(...position);
      ball.previousPosition.copy(ball.position);
      ball.interpolatedPosition.copy(ball.position);
      ball.quaternion.set(0, 0, 0, 1);
      ball.velocity.set(...velocity);
      ball.angularVelocity.set(...spin);
      ball.force.setZero();
      ball.torque.setZero();
      ball.aabbNeedsUpdate = true;
    }

    function snapshot() {
      return {position: ball.position.toArray(), velocity: ball.velocity.toArray(), spin: ball.angularVelocity.toArray()};
    }

    function step(dt, swing, reply) {
      const contacts = [];
      let seen;
      const active = [];
      for (const [body, motion] of [[paddle, swing], [opponent, reply]]) {
        body.collisionFilterMask = motion ? BALL_GROUP : 0;
        if (motion) {
          body.quaternion.set(...motion.rotation);
          body.velocity.set(...motion.to.map((value, index) => (value - motion.from[index]) / dt));
          active.push({body, from: motion.from});
        } else body.velocity.setZero();
      }
      const speed = Math.min(MAX_BALL_SPEED, ball.velocity.length());
      const bladeSpeed = Math.max(paddle.velocity.length(), opponent.velocity.length());
      const parts = Math.max(1, Math.ceil((speed + bladeSpeed) * dt / MAX_TRAVEL_METERS));
      const part = dt / parts;
      const spinDecay = Math.pow(1 - ball.angularDamping, part);
      const clearance = COURT.radius + MAX_TRAVEL_METERS;
      for (let i = 0; i < parts; i++) {
        for (const {body, from} of active) {
          body.position.set(...from);
          body.position.addScaledVector(i * part, body.velocity, body.position);
          body.aabbNeedsUpdate = true;
        }
        const velocity = ball.velocity;
        const drag = 0.075 * velocity.length();
        ball.angularVelocity.cross(velocity, air);
        // A small Magnus term makes the three spins affect flight as well as contact friction.
        ball.force.set(BALL_MASS * (air.x * 0.0028 - drag * velocity.x),
          BALL_MASS * (air.y * 0.0028 - drag * velocity.y), BALL_MASS * (air.z * 0.0028 - drag * velocity.z));
        const {x: vx, y: vy, z: vz} = velocity;
        const {x: bx, y: by, z: bz} = ball.position;
        // In free flight only the ball moves. Keep Cannon's force, damping and
        // integration order, and let the world clear any previous contacts.
        const freeFlight = !active.length && !world.contacts.length &&
          by > clearance && (Math.abs(bz) > netHalfThickness + clearance || by > netHeight + clearance);
        if (freeFlight) {
          ball.force.y -= BALL_MASS * GRAVITY;
          ball.angularVelocity.scale(spinDecay, ball.angularVelocity);
          ball.integrate(part, true, false);
          ball.force.setZero();
        } else {
          world.step(part);
        }
        for (const equation of world.contacts) {
          const first = equation.bi === ball;
          const other = first ? equation.bj : equation.bi;
          if (!equation.enabled || seen?.has(other.id)) continue;
          const direction = first ? 1 : -1;
          const normal = equation.ni;
          const impact = direction * ((vx - other.velocity.x) * normal.x + (vy - other.velocity.y) * normal.y +
            (vz - other.velocity.z) * normal.z);
          if (impact < 0.12) continue;
          if (!seen) seen = new Set();
          seen.add(other.id);
          const offset = first ? equation.ri : equation.rj;
          const name = names.get(other.id);
          contacts.push({surface: name === 'table' && direction * normal.y >= -0.55 ? 'table-edge' : name,
            at: i * part * 1000, position: [bx + offset.x, by + offset.y, bz + offset.z], impact});
          if (other.type === Body.KINEMATIC) other.collisionFilterMask = 0;
        }
        const nextSpeed = ball.velocity.length();
        if (nextSpeed > MAX_BALL_SPEED) ball.velocity.scale(MAX_BALL_SPEED / nextSpeed, ball.velocity);
      }
      return contacts;
    }

    return {step, snapshot, restore, position: ball.position, velocity: ball.velocity};
  }

  return {createCourt, bladeOutline, fromMatrix, COURT, STEP_MS, GRAVITY};
});
