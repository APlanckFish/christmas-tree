"""Rebuild the transparent fir branch with Blender -b -t 8 --factory-startup -P tools/bake_fir.py."""
import bpy
from math import cos, sin, pi
from mathutils import Vector
from pathlib import Path
from random import Random

rng = Random(25)
uniform = rng.uniform
scene = bpy.data.scenes.new("Fir bake")
verts, faces, indices = [], [], []
up = Vector((0, 0, 1))


def shoot(start, end, depth=2):
    axis = end - start
    direction = axis.normalized()
    side = direction.cross(up).normalized()
    vertical = side.cross(direction)
    bend = vertical * uniform(-.12, .1) + side * uniform(-.09, .09)

    def point(t):
        return start + axis * t + bend * (axis.length * sin(pi*t))

    # A tapering woody core.
    for i in range(13):
        t = i / 12
        for j in range(6):
            angle = j * pi / 3
            normal = side * cos(angle) + vertical * sin(angle)
            k = len(verts)
            verts.append(point(t) + normal * (.003 + .002*depth) * (1 - .85*t))
            if i:
                n = k + 1 if j < 5 else k - 5
                faces.append((k-6, n-6, n, k))
                indices.append(0)

    # Needles have a folded midrib so that they catch the rim light.
    for i in range(int(axis.length * 550)):
        t = rng.random()
        angle = i * 2.39996 + uniform(-.3, .3)
        normal = side * cos(angle) + vertical * sin(angle)
        offset = (direction * uniform(.55, 1.3) + normal * (1 - .55*t**7))
        offset = offset.normalized() * uniform(.036, .075)
        width = direction.cross(normal).normalized() * uniform(.0013, .003)
        a = point(t)
        mid = a + offset * .45 + normal * .005
        k = len(verts)
        verts.extend((a, mid-width, mid+width, mid+normal*.002, a+offset))
        faces.extend(((k,k+1,k+4,k+3), (k,k+3,k+4,k+2)))
        shade = int(min(5, 1 + uniform(0, 2.8) + (end.y+.5) + t + .45*normal.z))
        indices.extend((shade, shade))

    if depth:
        count = 9 if depth == 2 else 3
        for i in range(count):
            for sign in (-1, 1):
                t = .04 + .87 * (i + uniform(0, .65)) / count
                length = (.39 if depth == 2 else .129) * (1 - t**1.7) * uniform(.7, 1.03)
                tilt = uniform(.45, .94) * (1 - .32*t)
                branch = direction * cos(tilt) + side * (sign * sin(tilt)) + vertical * uniform(-.25, .4)
                shoot(point(t), point(t) + branch.normalized() * length, depth-1)


shoot(Vector((0, -.5, 0)), Vector((0, .415, 0)))
mesh = bpy.data.meshes.new('Abies')
mesh.from_pydata(verts, [], faces)
scene.collection.objects.link(bpy.data.objects.new('Branch', mesh))
for i, color in enumerate(((.12,.054,.016), (.007,.043,.03), (.012,.086,.045),
                           (.025,.144,.088), (.061,.215,.13), (.14,.31,.204))):
    mat = bpy.data.materials.new(str(i))
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = .62
    bsdf.inputs['Specular IOR Level'].default_value = .12
    mesh.materials.append(mat)
mesh.polygons.foreach_set('material_index', indices)
cam = bpy.data.cameras.new('Bake')
cam.type = 'ORTHO'
cam.ortho_scale = 1
scene.camera = bpy.data.objects.new('Bake', cam)
scene.collection.objects.link(scene.camera)
scene.camera.location.z = 3
scene.world = bpy.data.worlds.new('Fill')
scene.world.color = (.44,.55,.59)
for loc, power, color in [((1,2,2),95,(1,.94,.76)), ((-1,1,.4),55,(.58,.79,1))]:
    light = bpy.data.lights.new('Softbox', 'AREA')
    light.energy, light.color, light.size = power * .42, color, 1.8
    obj = bpy.data.objects.new('Softbox', light)
    scene.collection.objects.link(obj)
    obj.location = loc
    obj.rotation_euler = Vector(loc).to_track_quat('Z','Y').to_euler()
scene.render.engine = 'CYCLES'
scene.cycles.samples = 12
scene.cycles.max_bounces = 2
scene.cycles.use_denoising = False
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.filepath = str(Path(__file__).resolve().parents[1] / 'public' / 'fir.png')
bpy.ops.render.render(scene=scene.name, write_still=True)
