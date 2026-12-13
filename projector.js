// Tripo 的单网格 GLB，只有一张内嵌贴图。按片盘轴心拆分索引，机身和胶片保持静止。
const hubs = [[0.266, 0.163], [-0.318, 0.161]];

function parts(buffer) {
    const view = new DataView(buffer);
    const length = view.getUint32(12, true);
    const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
    const bytes = (index, Type = Uint8Array) => {
        const v = gltf.bufferViews[index];
        return new Type(buffer, 28 + length + (v.byteOffset || 0), v.byteLength / Type.BYTES_PER_ELEMENT);
    };
    const mesh = gltf.meshes[0].primitives[0];
    const attribute = name => bytes(gltf.accessors[mesh.attributes[name]].bufferView, Float32Array);
    const positions = attribute('POSITION');
    const indices = bytes(gltf.accessors[mesh.indices].bufferView, Uint16Array);
    const groups = [[], [], []];
    for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i], b = indices[i+1], c = indices[i+2];
        const center = axis => (positions[a*3+axis] + positions[b*3+axis] + positions[c*3+axis]) / 3;
        const x = center(0), y = center(1), z = center(2);
        const reel = x > .061 ? hubs.findIndex(([u,v]) => Math.hypot(z-u,y-v) < .179) : -1;
        groups[reel+1].push(a,b,c);
    }
    const image = gltf.images[0];
    return {
        positions, normals: attribute('NORMAL'), uv: attribute('TEXCOORD_0'), groups,
        texture: new Blob([bytes(image.bufferView)], { type: image.mimeType }),
    };
}

const vertex = `
attribute vec3 position, normal;
attribute vec2 uv;
uniform vec2 pivot;
uniform float yaw, tilt, spin;
varying vec2 tex;
varying vec3 n;
mat2 rot(float t) { return mat2(cos(t),sin(t),-sin(t),cos(t)); }
vec3 orient(vec3 p) {
    p.xz = rot(yaw) * p.xz;
    p.yz = rot(tilt) * p.yz;
    return p;
}
void main() {
    vec3 p = position;
    p.zy = pivot + rot(spin) * (p.zy - pivot);
    vec3 v = normal;
    v.zy = rot(spin) * v.zy;
    n = orient(v);
    tex = uv;
    p = orient(p);
    gl_Position = vec4(p.x * 1.81, p.y * 2.715, -p.z, 1.0);
}`;
const fragment = `
precision mediump float;
varying vec2 tex;
varying vec3 n;
uniform sampler2D paint;
void main() {
    vec3 light = normalize(vec3(-.6,.8,1.));
    vec3 unit = normalize(n);
    float diffuse = max(dot(unit,light),0.);
    float shine = pow(max(dot(unit,normalize(light+vec3(0.,0.,1.))),0.),32.);
    vec3 color = texture2D(paint,tex).rgb;
    gl_FragColor = vec4(color * (.79+.27*diffuse) + .085*shine,1.);
}`;

function renderer(gl, model, image) {
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER,vertex], [gl.FRAGMENT_SHADER,fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    function upload(target, values) {
        gl.bindBuffer(target, gl.createBuffer());
        gl.bufferData(target, values, gl.STATIC_DRAW);
    }
    for (const [name, data] of [['position', model.positions], ['normal', model.normals], ['uv', model.uv]]) {
        upload(gl.ARRAY_BUFFER, data);
        const attr = gl.getAttribLocation(program, name);
        gl.enableVertexAttribArray(attr);
        gl.vertexAttribPointer(attr, name === 'uv' ? 2 : 3, gl.FLOAT, false, 0, 0);
    }
    const counts = model.groups.map(group => group.length);
    upload(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(model.groups.flat()));
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if ((image.width & (image.width - 1)) || (image.height & (image.height - 1))) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    } else gl.generateMipmap(gl.TEXTURE_2D);
    gl.enable(gl.DEPTH_TEST);
    const uniform = name => gl.getUniformLocation(program,name);
    const yaw = uniform('yaw'), tilt = uniform('tilt'), spin = uniform('spin'), pivot = uniform('pivot');
    return (angle, pitch, rotation) => {
        gl.viewport(0,0,gl.canvas.width,gl.canvas.height);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.uniform1f(yaw,angle);
        gl.uniform1f(tilt,pitch);
        let offset = 0;
        counts.forEach((count,i) => {
            gl.uniform2fv(pivot, hubs[i-1] || [0,0]);
            gl.uniform1f(spin, i ? rotation : 0);
            gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,offset);
            offset += count*2;
        });
    };
}

export async function createProjector(container, reduced) {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, powerPreference: 'low-power' });
    if (!gl) throw Error('WebGL unavailable');
    const response = await fetch(new URL('./images/projector.glb', import.meta.url), { priority: 'low' });
    if (!response.ok) throw Error('GLB unavailable');
    const model = parts(await response.arrayBuffer());
    const bitmap = await createImageBitmap(model.texture);
    const paint = renderer(gl, model, bitmap);
    bitmap.close();
    if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw Error('WebGL initialization failed');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '拖动或按左右方向键旋转放映机，空格暂停片盘');
    const pause = container.querySelector('#pause');
    const image = container.querySelector('img');
    let angle = 1.23, tilt = .09, spin = 0, hover = 0, drag;
    let visible = false, ready = false, frame, last = 0, paused = false;
    function draw(time, force = false) {
        cancelAnimationFrame(frame);
        if (!visible || document.hidden || !canvas.width || gl.isContextLost()) return;
        if (!reduced.matches && !paused) {
            frame = requestAnimationFrame(draw);
            if (time - last < 30 && !drag && !force) return;
            spin += Math.max(0, Math.min(60, time - last)) * .00023;
        }
        last = time;
        paint(angle + hover, tilt, spin);
        // 仅当第一帧成功绘制时替换图片，慢网或 WebGL 不可用时保留静态构图。
        if (!ready) {
            if (gl.getError() !== gl.NO_ERROR) {
                cancelAnimationFrame(frame);
                return;
            }
            ready = true;
            image.setAttribute('aria-hidden', 'true');
            container.classList.add('live');
            pause.hidden = false;
        }
    }
    const refresh = () => draw(performance.now(), true);
    pause.onclick = () => {
        paused = !paused;
        pause.setAttribute('aria-pressed', String(paused));
        refresh();
    };
    const observer = new IntersectionObserver(entries => { visible = entries.at(-1).isIntersecting; refresh(); });
    const resize = new ResizeObserver(() => {
        canvas.width = Math.min(1650, Math.round(container.clientWidth * Math.min(devicePixelRatio, 2)));
        canvas.height = Math.round(canvas.width / 1.5);
        refresh();
    });
    function updateBeam() {
        container.classList.toggle('turned', Math.cos(angle - 1.23) < .985 || Math.abs(tilt - .09) > .1);
    }
    canvas.onpointerdown = event => {
        canvas.setPointerCapture(event.pointerId);
        angle += hover;
        hover = 0;
        drag = { x: event.clientX, y: event.clientY, angle, tilt };
    };
    canvas.onpointermove = event => {
        if (drag) {
            angle = drag.angle - (event.clientX - drag.x) / canvas.clientWidth * 5;
            tilt = Math.max(-.33, Math.min(.33, drag.tilt + (event.clientY - drag.y) * .003));
            updateBeam();
        } else if (!reduced.matches && event.pointerType === 'mouse') {
            hover = (.5 - event.offsetX / canvas.clientWidth) * .14;
        }
        if (paused || reduced.matches) refresh();
    };
    canvas.onlostpointercapture = () => { drag = null; };
    canvas.onpointerleave = () => { hover = 0; refresh(); };
    canvas.onkeydown = event => {
        if (event.key === ' ') pause.click();
        else if (event.key === 'ArrowLeft') angle += .15;
        else if (event.key === 'ArrowRight') angle -= .15;
        else return;
        event.preventDefault();
        updateBeam();
        refresh();
    };
    canvas.addEventListener('webglcontextlost', () => {
        visible = false;
        cancelAnimationFrame(frame);
        observer.disconnect();
        resize.disconnect();
        reduced.removeEventListener('change', refresh);
        document.removeEventListener('visibilitychange', refresh);
        pause.hidden = true;
        pause.onclick = null;
        canvas.remove();
        image.removeAttribute('aria-hidden');
        container.classList.remove('live', 'turned');
    });
    canvas.width = 0;
    container.append(canvas);
    observer.observe(canvas);
    resize.observe(container);
    reduced.addEventListener('change', refresh);
    document.addEventListener('visibilitychange', refresh);
}
