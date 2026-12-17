import type { Context } from "@nanoforge-dev/common";
import {
  AmbientLight,
  type BoxGeometry,
  type Camera,
  DirectionalLight,
  Group,
  type Light,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SphereGeometry,
  Texture,
  TorusGeometry,
} from "@nanoforge-dev/graphics-3d/three";
import { Position3D } from "@nanoforge/basics-3d/components/position-3d";
import { Rotation3D } from "@nanoforge/basics-3d/components/rotation-3d";
import { Scale3D } from "@nanoforge/basics-3d/components/scale-3d";
import { Box3D } from "@nanoforge/graphics-3d/components/box-3d";
import { Camera3D } from "@nanoforge/graphics-3d/components/camera-3d";
import { Light3D } from "@nanoforge/graphics-3d/components/light-3d";
import { Object3DComponent } from "@nanoforge/graphics-3d/components/object-3d-component";
import { Plane3D } from "@nanoforge/graphics-3d/components/plane-3d";
import { Sphere3D } from "@nanoforge/graphics-3d/components/sphere-3d";
import { toObject3D } from "@nanoforge/graphics-3d/object-3d";
import { draw3D } from "@nanoforge/graphics-3d/systems/draw-3d";
import { describe, expect, it, vi } from "vitest";

import { registry, runOn, spawn, useRegistry } from "../ecs";

useRegistry();

/** The part of graphics-3d's `ctx.graphics` that `draw3D` uses: a real scene and camera. */
const graphics3D = () => {
  // Like the library's: a perspective camera at (0, 0, 5), looking at the origin.
  const camera = new PerspectiveCamera();
  camera.position.set(0, 0, 5);
  const graphics = { scene: new Scene(), camera: camera as Camera };
  return { graphics, ctx: { app: { delta: 16 }, graphics } as unknown as Context };
};

/** What `draw3D` added for its components, without the default light. */
const shown = (scene: Scene) => scene.children.filter((child) => !(child instanceof Group));

describe("graphics-3d", () => {
  it("shows each shape, light and object, placed by Position3D, Rotation3D and Scale3D", () => {
    const { graphics, ctx } = graphics3D();
    const libraryCamera = graphics.camera;
    const torus = new Mesh(new TorusGeometry(), new MeshStandardMaterial());
    spawn(new Box3D(2, 3, 4, "#ff0000"), new Position3D(1, 2, 3), new Rotation3D(90, 0, -180));
    spawn(new Sphere3D(0.75, "blue"), new Scale3D(2, 2, 2));
    spawn(new Plane3D(10, 6));
    spawn(new Light3D("point", "#ffffff", 20), new Position3D(0, 4, 0));
    spawn(new Camera3D(60));
    spawn(new Object3DComponent(torus), new Position3D(-5, 0, 0));
    registry.addSystem(draw3D);

    runOn(ctx);

    expect(shown(graphics.scene)).toHaveLength(5);
    const [box, sphere, plane, light, object] = shown(graphics.scene) as Mesh[];
    expect((box?.geometry as BoxGeometry).parameters).toMatchObject({
      width: 2,
      height: 3,
      depth: 4,
    });
    expect((box?.material as MeshStandardMaterial).color.getHexString()).toBe("ff0000");
    expect(box?.position.toArray()).toEqual([1, 2, 3]);
    expect(box?.rotation.x).toBeCloseTo(Math.PI / 2);
    expect(box?.rotation.z).toBeCloseTo(-Math.PI);
    expect(sphere?.geometry).toBeInstanceOf(SphereGeometry);
    expect(sphere?.scale.toArray()).toEqual([2, 2, 2]);
    expect(plane?.geometry).toBeInstanceOf(PlaneGeometry);
    expect(light).toBeInstanceOf(PointLight);
    expect((light as unknown as Light).intensity).toBe(20);
    expect(light?.position.y).toBe(4);
    expect(object).toBe(torus);
    expect(torus.position.x).toBe(-5);
    expect(graphics.camera).toBe(libraryCamera);
    expect((libraryCamera as PerspectiveCamera).fov).toBe(60);
  });

  it("follows the fields: a new size rebuilds the geometry, a new color repaints, a new kind replaces the light", () => {
    const { graphics, ctx } = graphics3D();
    const box = new Box3D();
    const light = new Light3D("directional");
    spawn(box);
    spawn(light);
    registry.addSystem(draw3D);
    runOn(ctx);
    const [mesh, sun] = shown(graphics.scene) as [Mesh, DirectionalLight];
    const oldGeometry = mesh.geometry;
    const disposeGeometry = vi.spyOn(oldGeometry, "dispose");
    const disposeSun = vi.spyOn(sun, "dispose");

    runOn(ctx);
    expect(mesh.geometry).toBe(oldGeometry);

    box.width = 5;
    box.color = "#00ff00";
    light.kind = "ambient";
    runOn(ctx);

    expect(shown(graphics.scene)[0]).toBe(mesh);
    expect(mesh.geometry).not.toBe(oldGeometry);
    expect((mesh.geometry as BoxGeometry).parameters).toMatchObject({ width: 5 });
    expect(disposeGeometry).toHaveBeenCalledOnce();
    expect((mesh.material as MeshStandardMaterial).color.getHexString()).toBe("00ff00");
    expect(shown(graphics.scene)[1]).toBeInstanceOf(AmbientLight);
    expect(sun.parent).toBeNull();
    expect(disposeSun).toHaveBeenCalledOnce();
  });

  it("disposes what it made when its entity or component goes, and only takes the game's objects out", () => {
    const { graphics, ctx } = graphics3D();
    const texture = new Texture();
    const material = new MeshStandardMaterial({ map: texture });
    const torus = new Mesh(new TorusGeometry(), material);
    const killed = spawn(new Box3D());
    const stripped = spawn(new Object3DComponent(torus));
    registry.addSystem(draw3D);
    runOn(ctx);
    const [box] = shown(graphics.scene) as [Mesh];
    const made = [
      vi.spyOn(box.geometry, "dispose"),
      vi.spyOn(box.material as MeshStandardMaterial, "dispose"),
    ];
    const games = [
      vi.spyOn(torus.geometry, "dispose"),
      vi.spyOn(material, "dispose"),
      vi.spyOn(texture, "dispose"),
    ];

    registry.killEntity(killed);
    registry.removeComponent(stripped, Object3DComponent);
    runOn(ctx);

    expect(shown(graphics.scene)).toEqual([]);
    for (const dispose of made) expect(dispose).toHaveBeenCalledOnce();
    for (const dispose of games) expect(dispose).not.toHaveBeenCalled();
    expect(torus.parent).toBeNull();
  });

  it("leaves the game's objects alone: a swapped model, clones sharing a material, a clone added by hand", () => {
    const { graphics, ctx } = graphics3D();
    const material = new MeshStandardMaterial();
    const walk = new Mesh(new TorusGeometry(), material);
    const run = new Mesh(new TorusGeometry(), material);
    const model = new Object3DComponent(walk);
    spawn(model);
    const enemy = spawn(new Object3DComponent(walk.clone()));
    registry.addSystem(draw3D);
    runOn(ctx);
    const dispose = vi.spyOn(material, "dispose");
    const byHand = walk.clone();
    graphics.scene.add(byHand);

    model.object = run;
    registry.killEntity(enemy);
    runOn(ctx);
    model.object = walk;
    runOn(ctx);

    expect(dispose).not.toHaveBeenCalled();
    expect(walk.parent).toBe(graphics.scene);
    expect(run.parent).toBeNull();
    expect(byHand.parent).toBe(graphics.scene);
  });

  it("lights an unlit scene by default, until it has a light of its own", () => {
    const { graphics, ctx } = graphics3D();
    registry.addSystem(draw3D);
    runOn(ctx);

    const rig = graphics.scene.children.find((child) => child instanceof Group);
    expect(rig?.children.map((light) => light.type)).toEqual(["AmbientLight", "DirectionalLight"]);

    const lamp = spawn(new Light3D());
    runOn(ctx);
    expect(graphics.scene.children.some((child) => child instanceof Group)).toBe(false);

    registry.killEntity(lamp);
    runOn(ctx);
    expect(graphics.scene.children.some((child) => child instanceof Group)).toBe(true);
  });

  it("moves the library's camera from the first active Camera3D: its lens, and its place from the transform", () => {
    const { graphics, ctx } = graphics3D();
    const camera = graphics.camera as PerspectiveCamera;
    const off = new Camera3D(70, 0.1, 1000, false);
    const on = new Camera3D(40);
    spawn(off, new Position3D(0, 2, 8), new Rotation3D(-15, 0, 0));
    const entity = spawn(on);
    registry.addSystem(draw3D);
    runOn(ctx);

    expect(graphics.camera).toBe(camera);
    expect(camera.fov).toBe(40);
    expect(camera.position.toArray()).toEqual([0, 0, 5]);

    on.active = false;
    off.active = true;
    runOn(ctx);
    expect(camera.fov).toBe(70);
    expect(camera.position.toArray()).toEqual([0, 2, 8]);
    expect(camera.rotation.x).toBeCloseTo(-Math.PI / 12);

    // Back to a camera with no transform: its own pose, not the one the other left.
    off.active = false;
    on.active = true;
    runOn(ctx);
    expect(camera.position.toArray()).toEqual([0, 0, 5]);
    expect(camera.rotation.x).toBe(0);

    registry.killEntity(entity);
    runOn(ctx);
    expect(graphics.camera).toBe(camera);
    expect(camera.fov).toBe(40);
    expect(shown(graphics.scene)).toEqual([]);

    const flat = new OrthographicCamera();
    graphics.camera = flat;
    off.active = true;
    runOn(ctx);
    expect(flat.position.toArray()).toEqual([0, 2, 8]);
  });

  it("shows no second copy when its module is evaluated again (hot reload): the old one goes", async () => {
    const { graphics, ctx } = graphics3D();
    spawn(new Box3D());
    registry.addSystem(draw3D);
    runOn(ctx);
    const [box] = shown(graphics.scene);

    vi.resetModules();
    const reloaded = await import("@nanoforge/graphics-3d/systems/draw-3d");
    expect(reloaded.draw3D).not.toBe(draw3D);
    registry.clearSystems();
    registry.addSystem(reloaded.draw3D);
    runOn(ctx);

    expect(shown(graphics.scene)).toHaveLength(1);
    expect(box?.parent).toBeNull();
    expect(graphics.scene.children.filter((child) => child instanceof Group)).toHaveLength(1);
  });

  it("keeps an object that a new Object3DComponent still shows, as when the editor replaces it", () => {
    const { graphics, ctx } = graphics3D();
    const torus = new Mesh(new TorusGeometry(), new MeshStandardMaterial());
    const entity = spawn(new Object3DComponent(torus));
    registry.addSystem(draw3D);
    runOn(ctx);
    const dispose = vi.spyOn(torus.geometry, "dispose");

    registry.removeComponent(entity, Object3DComponent);
    registry.addComponent(entity, new Object3DComponent(torus));
    runOn(ctx);

    expect(torus.parent).toBe(graphics.scene);
    expect(dispose).not.toHaveBeenCalled();
  });

  it("follows the editor's live edits: a component replaced by a new one, an object field set to JSON", () => {
    const { graphics, ctx } = graphics3D();
    const torus = new Mesh(new TorusGeometry(), new MeshStandardMaterial());
    const object = new Object3DComponent(torus);
    const entity = spawn(new Box3D(), object);
    registry.addSystem(draw3D);
    runOn(ctx);
    const [box] = shown(graphics.scene) as [Mesh];
    const disposeBox = vi.spyOn(box.geometry, "dispose");

    registry.addComponent(entity, new Box3D(2));
    (object as { object: unknown }).object = { name: "typed in the inspector" };
    runOn(ctx);

    expect(shown(graphics.scene)).toHaveLength(2);
    expect(torus.parent).toBe(graphics.scene);
    const newBox = shown(graphics.scene).find((child) => child !== torus) as Mesh;
    expect(newBox).not.toBe(box);
    expect((newBox.geometry as BoxGeometry).parameters).toMatchObject({ width: 2 });
    expect(disposeBox).toHaveBeenCalledOnce();
  });

  it("keeps a sun put at the origin by a bare Position3D where it lights the scene, and counts nested lights", () => {
    const { graphics, ctx } = graphics3D();
    const sun = spawn(new Light3D(), new Position3D());
    registry.addSystem(draw3D);
    runOn(ctx);

    expect(shown(graphics.scene)[0]?.position.toArray()).toEqual([5, 10, 7]);
    expect(graphics.scene.children.some((child) => child instanceof Group)).toBe(false);

    registry.killEntity(sun);
    const lamp = new PointLight();
    spawn(new Object3DComponent(new Mesh(new TorusGeometry()).add(lamp)));
    runOn(ctx);
    expect(lamp.parent?.parent).toBe(graphics.scene);
    expect(graphics.scene.children.some((child) => child instanceof Group)).toBe(false);
  });

  it("sets a color once per change, so a wrong one warns once; an unknown light kind makes a sun", () => {
    const { graphics, ctx } = graphics3D();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const box = new Box3D(1, 1, 1, "not a color");
    spawn(box);
    spawn(new Light3D("laser" as Light3D["kind"]));
    registry.addSystem(draw3D);

    for (let i = 0; i < 5; i++) runOn(ctx);
    box.color = "#00ff00";
    runOn(ctx);

    expect(warn).toHaveBeenCalledOnce();
    const [mesh, light] = shown(graphics.scene) as [Mesh, Object3D];
    expect((mesh.material as MeshStandardMaterial).color.getHexString()).toBe("00ff00");
    expect(light).toBeInstanceOf(DirectionalLight);
    warn.mockRestore();
  });

  it("does nothing in an app without graphics-3d", () => {
    spawn(new Box3D());
    registry.addSystem(draw3D);

    expect(() => runOn({ app: { delta: 16 } } as unknown as Context)).not.toThrow();
  });

  it("toObject3D maps plain params, and updates the object it is given", () => {
    const box = toObject3D({ name: "Box3D", width: 2, height: 1, depth: 1, color: "red" }) as Mesh;
    const plane = toObject3D({ name: "Plane3D", width: 4, height: 4, color: "#888888" }) as Mesh;
    const sun = toObject3D({ name: "Light3D", kind: "directional", color: "white", intensity: 3 });
    const camera = toObject3D({ name: "Camera3D", fov: 75, near: 1, far: 50, active: true });

    expect((box.geometry as BoxGeometry).parameters).toMatchObject({ width: 2 });
    expect((plane.material as MeshStandardMaterial).side).toBe(2); // DoubleSide
    expect(sun).toBeInstanceOf(DirectionalLight);
    expect(sun.position.toArray()).toEqual([5, 10, 7]);
    expect(camera).toMatchObject({ fov: 75, near: 1, far: 50 });

    const same: Object3D = toObject3D(
      { name: "Box3D", width: 3, height: 1, depth: 1, color: "red" },
      box,
    );
    expect(same).toBe(box);
    expect(((same as Mesh).geometry as BoxGeometry).parameters).toMatchObject({ width: 3 });
  });
});
