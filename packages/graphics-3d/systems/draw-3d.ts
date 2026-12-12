import type { Context } from "@nanoforge-dev/common";
import type { Registry } from "@nanoforge-dev/ecs";
import "@nanoforge-dev/graphics-3d";
import {
  AmbientLight,
  DirectionalLight,
  Group,
  type Object3D,
  PerspectiveCamera,
  type Scene,
} from "@nanoforge-dev/graphics-3d/three";
import { Position3D } from "@nanoforge/basics-3d/components/position-3d";
import { Rotation3D } from "@nanoforge/basics-3d/components/rotation-3d";
import { Scale3D } from "@nanoforge/basics-3d/components/scale-3d";

import { Box3D } from "../components/box-3d";
import { Camera3D } from "../components/camera-3d";
import { Light3D } from "../components/light-3d";
import { Model3D } from "../components/model-3d";
import { Object3DComponent } from "../components/object-3d-component";
import { Plane3D } from "../components/plane-3d";
import { Sphere3D } from "../components/sphere-3d";
import { loadModel3D } from "../model-loader";
import { type Params3D, applyTransform3D, disposeObject3D, toObject3D } from "../object-3d";

/**
 * What `draw3D` put in the scene is marked, so the scene itself says what it showed: the next frame,
 * a marked object nothing shows any more goes, even after this module is evaluated again. The mark
 * holds the object's own `uuid`: `clone()` copies `userData` but not the `uuid`, so a clone the
 * game adds by hand is not taken for one of them.
 */
interface Mark {
  uuid: string;
  /** Made by `draw3D` (shapes, lights), so disposed with it; else the game's, only removed. */
  made: boolean;
  defaultLight?: true;
}

const mark = (object: Object3D, made: boolean, defaultLight?: true) => {
  object.userData["draw3D"] = { uuid: object.uuid, made, ...(defaultLight && { defaultLight }) };
};

const markOf = (object: Object3D): Mark | undefined => {
  const found = object.userData["draw3D"] as Mark | undefined;
  return found?.uuid === object.uuid ? found : undefined;
};

/** Where the library's camera starts, for a `Camera3D` without `Position3D` or `Rotation3D`. */
const CAMERA_START = { x: 0, y: 0, z: 5 };
const NO_ROTATION = { x: 0, y: 0, z: 0 };

/** The object of each component, made by `toObject3D`. */
const objectOf = new WeakMap<object, Object3D>();

/** The components that get an object in the scene, by the key the ECS gives them in a zipper. */
const KINDS = { Box3D, Sphere3D, Plane3D, Light3D, Object3DComponent, Model3D };

const addDefaultLight = (scene: Scene) => {
  const sun = new DirectionalLight(0xffffff, 2.5);
  sun.position.set(5, 10, 7);
  const light = new Group().add(new AmbientLight(0xffffff, 0.5), sun);
  mark(light, true, true);
  scene.add(light);
  return light;
};

/**
 * Shows the 3D components in the scene of `@nanoforge-dev/graphics-3d`: `Box3D`, `Sphere3D`,
 * `Plane3D`, `Light3D`, `Object3DComponent` and `Model3D`, placed by `Position3D`, `Rotation3D` and
 * `Scale3D` (basics-3d). The first active `Camera3D` moves the camera. Add it after the systems that
 * move entities.
 *
 * @remarks
 * Each component gets its Three.js object the first frame it is seen, which follows its fields
 * after that. A removed component, or a killed entity, loses its object: what `draw3D` made (a
 * shape, a light, a loaded model) is disposed, and an `Object3DComponent`'s object is only taken out of the scene,
 * since the game owns it and may share its geometries, materials and textures. Until the scene has
 * a light, it gets a default one (ambient and sun), so shapes are not black. The first active
 * `Camera3D` gives the camera its lens and the pose of its entity (`Position3D`, `Rotation3D`).
 *
 * @system
 * @side client
 */
export const draw3D = (registry: Registry, ctx: Context) => {
  // An app without Graphics3DLibrary has no `ctx.graphics`, or graphics-2d's.
  if (!ctx.graphics?.scene) return;
  const { scene, camera } = ctx.graphics;

  const positions = new Map<number, Position3D>(
    registry.getIndexedZipper([Position3D]).map(({ id, Position3D }) => [id, Position3D]),
  );
  const rotations = new Map<number, Rotation3D>(
    registry.getIndexedZipper([Rotation3D]).map(({ id, Rotation3D }) => [id, Rotation3D]),
  );
  const scales = new Map<number, Scale3D>(
    registry.getIndexedZipper([Scale3D]).map(({ id, Scale3D }) => [id, Scale3D]),
  );
  const place = (object: Object3D, id: number) =>
    applyTransform3D(object, positions.get(id), rotations.get(id), scales.get(id));

  const drawn = new Set<Object3D>();
  for (const [key, Kind] of Object.entries(KINDS))
    registry
      .getIndexedZipper([Kind])
      .forEach((row: { id: number } & Record<string, Params3D | undefined>) => {
        const component = row[key];
        if (!component) return;
        const previous = objectOf.get(component);
        const object = toObject3D(component, previous);
        objectOf.set(component, object);
        if (!markOf(object)) mark(object, key !== "Object3DComponent");
        if (object.parent !== scene) scene.add(object);
        // After `scene.add`: a load that ends once the group has no parent is dropped.
        if (object !== previous && component.name === "Model3D")
          void loadModel3D(object as Group, component.path, ctx.assets);
        place(object, row.id);
        // A sun at its target (the origin, where a bare Position3D puts it) has no direction.
        if (object instanceof DirectionalLight && object.position.equals(object.target.position))
          object.position.set(5, 10, 7);
        drawn.add(object);
      });

  const active = registry
    .getIndexedZipper([Camera3D])
    .find(({ Camera3D }: { Camera3D: Camera3D }) => Camera3D.active);
  if (active) {
    if (camera instanceof PerspectiveCamera) toObject3D(active.Camera3D, camera);
    // Each Camera3D has its own pose, not what the previous one left; a scale would only skew picking.
    applyTransform3D(
      camera,
      positions.get(active.id) ?? CAMERA_START,
      rotations.get(active.id) ?? NO_ROTATION,
    );
  }

  // Any light counts, nested ones too (a loaded model's), but not the default light's own or one about to go.
  const defaultLight = scene.children.find((child) => markOf(child)?.defaultLight);
  const lit = scene
    .getObjectsByProperty("isLight", true)
    .some((light) => light.parent !== defaultLight && (drawn.has(light) || !markOf(light)));
  if (!lit) drawn.add(defaultLight ?? addDefaultLight(scene));

  // `killEntity` and `removeComponent` don't tell: a marked object nothing showed this frame goes.
  for (const child of [...scene.children]) {
    const found = markOf(child);
    if (!found || drawn.has(child)) continue;
    delete child.userData["draw3D"];
    if (found.made) disposeObject3D(child);
    else child.removeFromParent();
  }
};
