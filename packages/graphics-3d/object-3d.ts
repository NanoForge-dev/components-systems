import {
  AmbientLight,
  BoxGeometry,
  type BufferGeometry,
  type Color,
  DirectionalLight,
  DoubleSide,
  FrontSide,
  Group,
  type Light,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  SphereGeometry,
  Texture,
} from "@nanoforge-dev/graphics-3d/three";

import type { Box3D } from "./components/box-3d";
import type { Camera3D } from "./components/camera-3d";
import type { Light3D } from "./components/light-3d";
import type { Model3D } from "./components/model-3d";
import type { Object3DComponent } from "./components/object-3d-component";
import type { Plane3D } from "./components/plane-3d";
import type { Sphere3D } from "./components/sphere-3d";

type Params<C, N extends string> = Omit<C, "name"> & { name: N };
type ShapeParams =
  Params<Box3D, "Box3D"> | Params<Sphere3D, "Sphere3D"> | Params<Plane3D, "Plane3D">;

/**
 * The params of a graphics-3d component, told apart by `name`: a component, or a plain object with
 * the same fields (`{ name: "Box3D", width: 2, height: 1, depth: 1, color: "red" }`).
 */
export type Params3D =
  | ShapeParams
  | Params<Light3D, "Light3D">
  | Params<Camera3D, "Camera3D">
  | Params<Object3DComponent, "Object3DComponent">
  | Params<Model3D, "Model3D">;

/** A point or a vector on three axes, like `Position3D`. */
export interface Xyz {
  x: number;
  y: number;
  z: number;
}

/**
 * The Three.js object for a component's params: `draw3D` and the editor's 3D Scene screen both use
 * it, so they show the same thing.
 *
 * @remarks
 * Uses only Three.js, no ECS and no `ctx`. Pass the object it returned last time as `previous`: it
 * comes back updated, or a new object when it can't be (a light whose `kind` changed), and then the
 * caller disposes the previous one ({@link disposeObject3D}). Changes are found by comparing with
 * the object itself: a geometry's `parameters`, a light's class, a camera's lens.
 */
export const toObject3D = (params: Params3D, previous?: Object3D): Object3D => {
  switch (params.name) {
    case "Box3D":
    case "Sphere3D":
    case "Plane3D":
      return meshFor(params, previous);
    case "Light3D":
      return lightFor(params, previous);
    case "Camera3D":
      return cameraFor(params, previous);
    case "Object3DComponent":
      // The editor's live edits write JSON: anything but an Object3D keeps what was shown.
      return (params.object as Partial<Object3D> | undefined)?.isObject3D
        ? params.object
        : (previous ?? new Group());
    case "Model3D": // an empty group that draw3D fills; a new path gets a new group, so it reloads
      return previous?.userData["path"] === params.path
        ? previous
        : Object.assign(new Group(), { userData: { path: params.path } });
  }
};

/** Places an object: rotation in degrees, as in `Rotation3D`. Leaves out what isn't given. */
export const applyTransform3D = (object: Object3D, position?: Xyz, rotation?: Xyz, scale?: Xyz) => {
  if (position) object.position.set(position.x, position.y, position.z);
  if (rotation)
    object.rotation.set(
      MathUtils.degToRad(rotation.x),
      MathUtils.degToRad(rotation.y),
      MathUtils.degToRad(rotation.z),
    );
  if (scale) object.scale.set(scale.x, scale.y, scale.z);
};

/** Removes an object from its parent and frees the GPU memory of its geometries, materials and textures. */
export const disposeObject3D = (object: Object3D) => {
  object.removeFromParent();
  object.traverse((child) => {
    const { geometry, material } = child as Object3D & {
      geometry?: BufferGeometry;
      material?: object | object[];
    };
    geometry?.dispose();
    for (const item of [material ?? []].flat()) {
      for (const value of Object.values(item)) if (value instanceof Texture) value.dispose();
      (item as { dispose?(): void }).dispose?.();
    }
    (child as { dispose?(): void }).dispose?.();
  });
};

/** The CSS string each color was last set from: an invalid one warns at each `set`. */
const colorSource = new WeakMap<Color, string>();

/** Sets a color from a CSS string, only when the string changed. */
const paint = (color: Color, value: string) => {
  if (colorSource.get(color) === value) return;
  color.set(value);
  colorSource.set(color, value);
};

/** The geometry of a shape: `current` when it already has this shape and size. */
const geometryFor = (params: ShapeParams, current?: BufferGeometry): BufferGeometry => {
  switch (params.name) {
    case "Box3D": {
      const { width, height, depth } = params;
      const same =
        current instanceof BoxGeometry &&
        current.parameters.width === width &&
        current.parameters.height === height &&
        current.parameters.depth === depth;
      return same ? current : new BoxGeometry(width, height, depth);
    }
    case "Sphere3D": {
      const same = current instanceof SphereGeometry && current.parameters.radius === params.radius;
      return same ? current : new SphereGeometry(params.radius, 32, 16);
    }
    case "Plane3D": {
      const { width, height } = params;
      const same =
        current instanceof PlaneGeometry &&
        current.parameters.width === width &&
        current.parameters.height === height;
      return same ? current : new PlaneGeometry(width, height);
    }
  }
};

const meshFor = (params: ShapeParams, previous?: Object3D) => {
  const mesh =
    previous instanceof Mesh
      ? (previous as Mesh<BufferGeometry, MeshStandardMaterial>)
      : new Mesh(
          undefined,
          new MeshStandardMaterial({ side: params.name === "Plane3D" ? DoubleSide : FrontSide }),
        );
  const geometry = geometryFor(params, mesh.geometry);
  if (geometry !== mesh.geometry) {
    mesh.geometry.dispose();
    mesh.geometry = geometry;
  }
  paint(mesh.material.color, params.color);
  return mesh;
};

const LIGHTS = { ambient: AmbientLight, directional: DirectionalLight, point: PointLight };

const lightFor = (params: Params<Light3D, "Light3D">, previous?: Object3D) => {
  // A kind from hand-written code may be none of them: a sun, rather than an error every frame.
  const Kind = LIGHTS[params.kind] ?? DirectionalLight;
  let light = previous as Light;
  if (!(previous instanceof Kind)) {
    light = new Kind();
    // A sun lights toward the origin, from above and in front until it has a Position3D.
    if (light instanceof DirectionalLight) light.position.set(5, 10, 7);
  }
  paint(light.color, params.color);
  light.intensity = params.intensity;
  return light;
};

/** A camera with the lens of the params: `previous` when it is a perspective camera. */
const cameraFor = (params: Params<Camera3D, "Camera3D">, previous?: Object3D) => {
  let camera = previous as PerspectiveCamera;
  if (!(previous instanceof PerspectiveCamera)) {
    camera = new PerspectiveCamera();
    camera.position.set(0, 0, 5);
  }
  if (camera.fov !== params.fov || camera.near !== params.near || camera.far !== params.far) {
    camera.fov = params.fov;
    camera.near = params.near;
    camera.far = params.far;
    camera.updateProjectionMatrix();
  }
  return camera;
};
