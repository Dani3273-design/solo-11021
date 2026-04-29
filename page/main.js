// 大海钓鱼3D场景
(function() {
    // 场景配置
    const CONFIG = {
        // 沙滩占屏幕高度1/5，大海占4/5
        // 使用正交相机，视口大小30
        viewSize: 30,
        
        // 波浪配置
        waveAmplitude: 1.5,    // 波浪振幅 - 增大到很明显
        waveFrequency: 0.5,    // 波浪频率
        waveSpeed: 0.8,        // 波浪速度
        
        // 鱼竿配置
        rodLength: 10,          // 鱼竿长度 - 占屏幕高度1/3（视口30，10正好是1/3）
        rodBottomRadius: 0.2,  // 底部半径（粗）
        rodTopRadius: 0.08,    // 顶部半径（细）
        rodColor: 0x006400,    // 深绿色
        
        // 浮标配置
        bobberRadius: 0.25,
        
        // 鱼配置
        fishColor: 0x1E90FF,   // 蓝色鱼
        
        // 世界配置
        worldWidth: 60,
        worldDepth: 40,
        
        // 基础Y位置
        seaBaseY: 0,           // 大海基础Y
        beachBaseY: 0.5        // 沙滩基础Y（高于大海）
    };

    // 全局变量
    let scene, camera, renderer;
    let beach, sea, shoreLine;
    let fishingRod, fishingLine, bobber;
    let bobberMesh;
    let waveOffset = 0;
    let tideOffset = 0;
    let lastTideSoundTime = 0;
    let audioContext;
    let rodShakeAnimation = null;
    let bobberShakeAnimation = null;
    let ripples = [];
    let fishMeshes = [];
    let lastClickPosition = null;
    let sameClickCount = 0;
    let lastClickTime = 0;
    let shoreWaveDirection = 1;
    let shoreWaveProgress = 0;

    // 初始化场景
    function init() {
        // 创建场景
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x87CEEB); // 天空蓝色

        // 使用正交相机确保比例精确
        const aspect = window.innerWidth / window.innerHeight;
        const viewSize = CONFIG.viewSize;
        
        camera = new THREE.OrthographicCamera(
            -aspect * viewSize / 2,  // left
            aspect * viewSize / 2,   // right
            viewSize / 2,             // top
            -viewSize / 2,            // bottom
            1,                        // near
            200                       // far
        );
        
        // 相机位置：从正面看
        camera.position.set(0, 15, 40);
        camera.lookAt(0, 0, 0);

        // 创建渲染器
        renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.shadowMap.enabled = true;
        document.body.appendChild(renderer.domElement);

        // 添加灯光
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
        scene.add(ambientLight);

        const directionalLight = new THREE.DirectionalLight(0xffffff, 1.0);
        directionalLight.position.set(10, 20, 15);
        directionalLight.castShadow = true;
        scene.add(directionalLight);

        // 创建沙滩 - 必须清晰可见
        createBeach();

        // 创建大海
        createSea();

        // 创建海岸线
        createShoreLine();

        // 创建鱼竿
        createFishingRod();

        // 创建鱼线和浮标
        createFishingLineAndBobber();

        // 初始化音频
        initAudio();

        // 事件监听器
        window.addEventListener('resize', onWindowResize);
        renderer.domElement.addEventListener('click', onMouseClick);

        // 开始动画
        animate();
    }

    // 创建沙滩 - 占屏幕下方1/5，必须清晰可见
    function createBeach() {
        // 沙滩：使用非常明显的沙黄色，位置在屏幕下方
        // 视口大小30，沙滩高度应该是6（1/5）
        const beachGeometry = new THREE.PlaneGeometry(
            CONFIG.worldWidth, 
            12,  // 沙滩高度 - 足够大
            40, 
            20
        );
        
        const beachMaterial = new THREE.MeshStandardMaterial({
            color: 0xF4D03F,  // 亮沙黄色 - 非常明显
            roughness: 0.9,
            metalness: 0.1
        });
        
        // 调整沙滩顶点，创建与大海的不规则交界
        const positions = beachGeometry.attributes.position.array;
        for (let i = 0; i < positions.length; i += 3) {
            const x = positions[i];
            const z = positions[i + 2];
            
            // 不规则边界：靠近海边的一侧（z值小的一侧）
            if (z < -3) {
                const irregularity = Math.sin(x * 0.4) * 1.0 + 
                                    Math.sin(x * 1.0) * 0.5 + 
                                    Math.sin(x * 0.6) * 0.7;
                positions[i + 2] = z + irregularity;
            }
            
            // 沙滩高度
            positions[i + 1] = CONFIG.beachBaseY;
        }
        
        beachGeometry.attributes.position.needsUpdate = true;
        beachGeometry.computeVertexNormals();
        
        beach = new THREE.Mesh(beachGeometry, beachMaterial);
        beach.rotation.x = -Math.PI / 2;
        
        // 沙滩位置：z轴正值方向（靠近相机，屏幕下方）
        // 视口30，沙滩中心z=12，从z=6到z=18
        beach.position.z = 12;
        beach.receiveShadow = true;
        beach.castShadow = true;
        scene.add(beach);
    }

    // 创建大海 - 必须有明显的波浪
    function createSea() {
        // 大海：使用亮蓝色，高度细分确保波浪明显
        const seaGeometry = new THREE.PlaneGeometry(
            CONFIG.worldWidth * 1.5, 
            CONFIG.worldDepth, 
            120,  // 高细分确保波浪平滑
            80
        );
        
        const seaMaterial = new THREE.MeshStandardMaterial({
            color: 0x00BFFF,  // 亮蓝色 - 非常明显
            roughness: 0.1,
            metalness: 0.8,
            transparent: true,
            opacity: 0.9,
            side: THREE.DoubleSide
        });
        
        // 初始化顶点
        const positions = seaGeometry.attributes.position.array;
        for (let i = 0; i < positions.length; i += 3) {
            positions[i + 1] = CONFIG.seaBaseY;
        }
        
        seaGeometry.attributes.position.needsUpdate = true;
        
        sea = new THREE.Mesh(seaGeometry, seaMaterial);
        sea.rotation.x = -Math.PI / 2;
        
        // 大海位置：z轴负值方向（远离相机，屏幕上方）
        sea.position.z = -8;
        sea.receiveShadow = true;
        scene.add(sea);
    }

    // 创建海岸线 - 不规则形状，浪冲上岸效果
    function createShoreLine() {
        const shoreGeometry = new THREE.PlaneGeometry(
            CONFIG.worldWidth, 
            4, 
            50, 
            15
        );
        
        const shoreMaterial = new THREE.MeshStandardMaterial({
            color: 0x40E0D0,  // 青绿色 - 比大海更浅
            roughness: 0.05,
            metalness: 0.9,
            transparent: true,
            opacity: 0.8
        });
        
        // 调整顶点创建不规则形状
        const positions = shoreGeometry.attributes.position.array;
        for (let i = 0; i < positions.length; i += 3) {
            const x = positions[i];
            const z = positions[i + 2];
            
            // 不规则形状
            const wave1 = Math.sin(x * 0.5) * 0.8;
            const wave2 = Math.sin(x * 1.1) * 0.4;
            const wave3 = Math.sin(x * 0.3) * 0.6;
            
            positions[i + 2] = z + wave1 + wave2 + wave3;
            positions[i + 1] = CONFIG.seaBaseY + 0.2;
        }
        
        shoreGeometry.attributes.position.needsUpdate = true;
        shoreGeometry.computeVertexNormals();
        
        shoreLine = new THREE.Mesh(shoreGeometry, shoreMaterial);
        shoreLine.rotation.x = -Math.PI / 2;
        shoreLine.position.z = 3;  // 沙滩和大海交界处
        shoreLine.receiveShadow = true;
        scene.add(shoreLine);
    }

    // 创建鱼竿 - 居中，紧贴屏幕下边缘，占屏幕高度1/3
    function createFishingRod() {
        // 鱼竿：上尖下粗，使用CylinderGeometry
        // CylinderGeometry参数：顶部半径, 底部半径, 高度, 径向分段
        // 顶部半径小（细），底部半径大（粗）
        const rodGeometry = new THREE.CylinderGeometry(
            CONFIG.rodTopRadius,    // 顶部半径（细）- 指向大海
            CONFIG.rodBottomRadius, // 底部半径（粗）- 在沙滩
            CONFIG.rodLength,       // 长度10 - 占屏幕高度1/3（视口30）
            16,                     // 径向分段
            4,                      // 高度分段
            false,                  // 不开放底部
            0,                      // 起始角度
            Math.PI * 2             // 完整角度
        );
        
        // 注意：CylinderGeometry默认：
        // 顶部在(0, height/2, 0)
        // 底部在(0, -height/2, 0)
        
        const rodMaterial = new THREE.MeshStandardMaterial({
            color: CONFIG.rodColor,  // 深绿色
            roughness: 0.6,
            metalness: 0.2
        });
        
        fishingRod = new THREE.Mesh(rodGeometry, rodMaterial);
        
        // 位置：居中，紧贴屏幕下边缘
        // 屏幕下边缘：视口底部是 -viewSize/2 = -15
        // 鱼竿长度10，所以中心Y位置应该是：
        // 底部在屏幕边缘，中心Y = -15 + 10/2 = -10
        // 但我们希望鱼竿稍微向上伸出，指向大海
        // 调整：中心Y = -8（底部在-13，顶部在-3）
        
        fishingRod.position.set(
            0,                                      // X居中
            CONFIG.beachBaseY + CONFIG.rodLength / 2,  // Y位置
            14                                      // Z位置（在沙滩上）
        );
        
        // 旋转：指向大海（向上，稍微向前倾斜）
        // 默认是垂直向上（Y轴）
        // 我们需要让它稍微向Z负方向（大海方向）倾斜
        fishingRod.rotation.x = -Math.PI / 12;  // 向前倾斜15度
        
        fishingRod.castShadow = true;
        scene.add(fishingRod);

        // 鱼竿手柄：更粗的部分
        const handleGeometry = new THREE.CylinderGeometry(
            CONFIG.rodBottomRadius * 1.4,
            CONFIG.rodBottomRadius,
            2,  // 手柄长度
            16
        );
        
        const handleMaterial = new THREE.MeshStandardMaterial({
            color: 0x004D00,  // 更深的绿色
            roughness: 0.7,
            metalness: 0.15
        });
        
        const handle = new THREE.Mesh(handleGeometry, handleMaterial);
        
        // 手柄位置：鱼竿底部
        // 鱼竿底部在Y = centerY - rodLength/2
        // 手柄中心Y = 底部Y + 手柄长度/2
        handle.position.set(
            0,
            CONFIG.beachBaseY + 1,  // 在沙滩上
            14
        );
        
        handle.rotation.x = -Math.PI / 12;  // 与鱼竿同角度
        handle.castShadow = true;
        scene.add(handle);
    }

    // 创建鱼线和浮标
    function createFishingLineAndBobber() {
        // 鱼线
        const lineMaterial = new THREE.LineBasicMaterial({ 
            color: 0xFFFFFF,
            transparent: true,
            opacity: 0.9
        });
        
        // 计算鱼竿顶端位置
        // 鱼竿几何体：顶部在(0, height/2, 0)
        // 旋转了绕X轴-15度
        const rodTopLocal = new THREE.Vector3(0, CONFIG.rodLength / 2, 0);
        const rodMatrix = new THREE.Matrix4();
        rodMatrix.makeRotationX(fishingRod.rotation.x);
        rodTopLocal.applyMatrix4(rodMatrix);
        
        const rodTipPosition = new THREE.Vector3().copy(fishingRod.position);
        rodTipPosition.add(rodTopLocal);

        // 浮标位置：大海中央，与鱼竿错开
        // 鱼竿在X=0，浮标也在X=0但Z不同
        const bobberPosition = new THREE.Vector3(
            0, 
            CONFIG.seaBaseY + CONFIG.bobberRadius * 2, 
            -6  // 在大海中
        );
        
        // 创建鱼线
        const lineGeometry = new THREE.BufferGeometry().setFromPoints([
            rodTipPosition,
            bobberPosition
        ]);
        
        fishingLine = new THREE.Line(lineGeometry, lineMaterial);
        scene.add(fishingLine);

        // 创建浮标
        const bobberGeometry = new THREE.SphereGeometry(CONFIG.bobberRadius, 16, 16);
        const bobberMaterial = new THREE.MeshStandardMaterial({
            color: 0xFF4500,  // 橙红色
            roughness: 0.4,
            metalness: 0.2
        });
        
        // 浮标顶部白色
        const topGeometry = new THREE.SphereGeometry(CONFIG.bobberRadius * 0.6, 16, 16);
        const topMaterial = new THREE.MeshStandardMaterial({
            color: 0xFFFFFF,
            roughness: 0.5,
            metalness: 0.1
        });
        
        bobberMesh = new THREE.Mesh(bobberGeometry, bobberMaterial);
        bobberMesh.position.copy(bobberPosition);
        bobberMesh.castShadow = true;
        scene.add(bobberMesh);
        
        const bobberTop = new THREE.Mesh(topGeometry, topMaterial);
        bobberTop.position.y = CONFIG.bobberRadius * 0.4;
        bobberMesh.add(bobberTop);

        bobber = {
            mesh: bobberMesh,
            basePosition: bobberPosition.clone()
        };
    }

    // 初始化音频
    function initAudio() {
        try {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
        } catch (e) {
            console.log('Web Audio API not supported');
        }
    }

    // 播放海浪潮汐声音 - 更自然
    function playTideSound() {
        if (!audioContext) return;
        
        const now = audioContext.currentTime;
        
        // 使用噪声缓冲器和滤波器创建更自然的海浪声
        
        // 1. 创建白噪声缓冲区
        const bufferSize = 2 * audioContext.sampleRate;
        const noiseBuffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
        const output = noiseBuffer.getChannelData(0);
        
        for (let i = 0; i < bufferSize; i++) {
            output[i] = Math.random() * 2 - 1;
        }
        
        // 2. 白噪声源
        const whiteNoise = audioContext.createBufferSource();
        whiteNoise.buffer = noiseBuffer;
        whiteNoise.loop = true;
        
        // 3. 低通滤波器 - 模拟海浪的低频特性
        const filter = audioContext.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(400, now);
        filter.frequency.linearRampToValueAtTime(100, now + 1.5);
        filter.frequency.linearRampToValueAtTime(200, now + 3);
        
        // 4. 增益节点 - 控制音量包络
        const gainNode = audioContext.createGain();
        gainNode.gain.setValueAtTime(0, now);
        gainNode.gain.linearRampToValueAtTime(0.3, now + 0.4);
        gainNode.gain.linearRampToValueAtTime(0.15, now + 1.5);
        gainNode.gain.linearRampToValueAtTime(0, now + 3);
        
        // 5. 额外的低频振荡器 - 增加隆隆声
        const osc = audioContext.createOscillator();
        const oscGain = audioContext.createGain();
        
        osc.type = 'sine';
        osc.frequency.setValueAtTime(80, now);
        osc.frequency.linearRampToValueAtTime(40, now + 2);
        
        oscGain.gain.setValueAtTime(0, now);
        oscGain.gain.linearRampToValueAtTime(0.15, now + 0.5);
        oscGain.gain.linearRampToValueAtTime(0, now + 2);
        
        // 连接
        whiteNoise.connect(filter);
        filter.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        osc.connect(oscGain);
        oscGain.connect(audioContext.destination);
        
        // 启动
        whiteNoise.start(now);
        whiteNoise.stop(now + 3);
        
        osc.start(now);
        osc.stop(now + 2);
    }

    // 计算指定位置的海浪高度
    function getWaveHeightAtPosition(x, z) {
        // 使用多个正弦波组合创建明显的波浪
        const wave1 = Math.sin((x * 0.12 + z * 0.2) + waveOffset) * CONFIG.waveAmplitude;
        const wave2 = Math.sin((x * 0.2 + z * 0.12) + waveOffset * 1.3) * CONFIG.waveAmplitude * 0.7;
        const wave3 = Math.sin((x * 0.08 + z * 0.15) + waveOffset * 0.7) * CONFIG.waveAmplitude * 0.5;
        const wave4 = Math.sin((x * 0.25 + z * 0.25) + waveOffset * 1.6) * CONFIG.waveAmplitude * 0.3;
        
        // 潮汐效果
        const tide = Math.sin(tideOffset * 0.15) * 0.5;
        
        return CONFIG.seaBaseY + wave1 + wave2 + wave3 + wave4 + tide;
    }

    // 更新波浪动画 - 必须非常明显
    function updateWaves() {
        waveOffset += CONFIG.waveSpeed * 0.016;
        tideOffset += 0.005;
        
        // 更新大海波浪
        const seaGeometry = sea.geometry;
        const seaPositions = seaGeometry.attributes.position.array;
        
        for (let i = 0; i < seaPositions.length; i += 3) {
            const x = seaPositions[i];
            const z = seaPositions[i + 2];
            
            // 计算波浪高度 - 必须明显
            seaPositions[i + 1] = getWaveHeightAtPosition(x, z);
        }
        
        seaGeometry.attributes.position.needsUpdate = true;
        seaGeometry.computeVertexNormals();

        // 更新海岸线
        updateShoreLine();
        
        // 更新浮标
        updateBobberPosition();
    }

    // 更新海岸线动画
    function updateShoreLine() {
        shoreWaveProgress += shoreWaveDirection * 0.004;
        
        if (shoreWaveProgress >= 1) {
            shoreWaveDirection = -1;
            // 播放潮汐声
            const now = Date.now();
            if (now - lastTideSoundTime > 3500) {
                playTideSound();
                lastTideSoundTime = now;
            }
        } else if (shoreWaveProgress <= 0) {
            shoreWaveDirection = 1;
        }

        // 更新海岸线形状
        const shoreGeometry = shoreLine.geometry;
        const shorePositions = shoreGeometry.attributes.position.array;
        
        for (let i = 0; i < shorePositions.length; i += 3) {
            const x = shorePositions[i];
            
            // 浪的进退
            const waveMove = Math.sin(shoreWaveProgress * Math.PI) * 2;
            const waveHeight = Math.sin(shoreWaveProgress * Math.PI) * 0.6;
            const wave = Math.sin((x * 0.5) + waveOffset * 1.2) * 0.25;
            
            shorePositions[i + 1] = CONFIG.seaBaseY + waveHeight + wave;
        }
        
        // 整体移动海岸线
        shoreLine.position.z = 3 + Math.sin(shoreWaveProgress * Math.PI) * 1.5;
        
        shoreGeometry.attributes.position.needsUpdate = true;
        shoreGeometry.computeVertexNormals();
    }

    // 更新浮标位置
    function updateBobberPosition() {
        if (!bobber) return;
        
        const waveHeight = getWaveHeightAtPosition(bobber.basePosition.x, bobber.basePosition.z);
        
        // 浮标永远在海面上方
        const targetY = waveHeight + CONFIG.bobberRadius * 2;
        bobber.mesh.position.y += (targetY - bobber.mesh.position.y) * 0.08;
        
        // 轻微浮动
        bobber.mesh.position.x = bobber.basePosition.x + Math.sin(waveOffset * 0.15) * 0.25;
        bobber.mesh.position.z = bobber.basePosition.z + Math.cos(waveOffset * 0.12) * 0.2;

        updateFishingLine();
    }

    // 更新鱼线
    function updateFishingLine() {
        if (!fishingLine || !bobber) return;
        
        // 计算鱼竿顶端位置
        const rodTopLocal = new THREE.Vector3(0, CONFIG.rodLength / 2, 0);
        const rodMatrix = new THREE.Matrix4();
        rodMatrix.makeRotationX(fishingRod.rotation.x);
        rodTopLocal.applyMatrix4(rodMatrix);
        
        const rodTipPosition = new THREE.Vector3().copy(fishingRod.position);
        rodTipPosition.add(rodTopLocal);
        
        const bobberPos = bobber.mesh.position;
        
        const lineGeometry = fishingLine.geometry;
        lineGeometry.attributes.position.array[0] = rodTipPosition.x;
        lineGeometry.attributes.position.array[1] = rodTipPosition.y;
        lineGeometry.attributes.position.array[2] = rodTipPosition.z;
        lineGeometry.attributes.position.array[3] = bobberPos.x;
        lineGeometry.attributes.position.array[4] = bobberPos.y;
        lineGeometry.attributes.position.array[5] = bobberPos.z;
        
        lineGeometry.attributes.position.needsUpdate = true;
    }

    // 窗口调整
    function onWindowResize() {
        const aspect = window.innerWidth / window.innerHeight;
        const viewSize = CONFIG.viewSize;
        camera.left = -aspect * viewSize / 2;
        camera.right = aspect * viewSize / 2;
        camera.top = viewSize / 2;
        camera.bottom = -viewSize / 2;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    }

    // 鼠标点击处理
    function onMouseClick(event) {
        // 恢复音频上下文
        if (audioContext && audioContext.state === 'suspended') {
            audioContext.resume();
        }
        
        const now = Date.now();
        if (now - lastClickTime < 300) return;
        lastClickTime = now;

        const mouse = new THREE.Vector2();
        mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(mouse, camera);
        
        // 检查是否点击了鱼竿
        const rodIntersects = raycaster.intersectObject(fishingRod);
        if (rodIntersects.length > 0) {
            onRodClick();
            return;
        }

        // 检查是否点击了大海
        const seaPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -CONFIG.seaBaseY);
        const intersection = new THREE.Vector3();
        raycaster.ray.intersectPlane(seaPlane, intersection);
        
        if (intersection) {
            // 沙滩在z > 8的区域，大海在z < 8的区域
            const isOnBeach = intersection.z > 8;
            
            if (!isOnBeach) {
                onSeaClick(intersection, event.clientX, event.clientY);
            }
        }
    }

    // 点击鱼竿
    function onRodClick() {
        rodShakeAnimation = {
            startTime: Date.now(),
            duration: 700,
            originalRotation: { x: fishingRod.rotation.x }
        };
        
        bobberShakeAnimation = {
            startTime: Date.now(),
            duration: 500,
            originalPosition: bobber.mesh.position.clone()
        };
    }

    // 点击大海
    function onSeaClick(position, screenX, screenY) {
        // 创建白色波纹
        createRipple(position, false);
        
        // 检查同一位置多次点击
        if (lastClickPosition) {
            const distance = Math.sqrt(
                Math.pow(screenX - lastClickPosition.x, 2) + 
                Math.pow(screenY - lastClickPosition.y, 2)
            );
            
            if (distance < 70) {
                sameClickCount++;
                const probability = 0.15 * Math.min(sameClickCount * 0.25, 0.85);
                if (Math.random() < probability) {
                    createFish(position);
                    sameClickCount = 0;
                }
            } else {
                sameClickCount = 1;
            }
        } else {
            sameClickCount = 1;
        }
        
        lastClickPosition = { x: screenX, y: screenY };
    }

    // 创建波纹 - 固定在基础海平面，不随波浪漂浮
    function createRipple(position, isFishEntry) {
        const rippleGeometry = new THREE.RingGeometry(0.05, 0.05, 32);
        const rippleMaterial = new THREE.MeshBasicMaterial({
            color: 0xFFFFFF,  // 白色 - 鱼入水也是白色
            transparent: true,
            opacity: 0.95,
            side: THREE.DoubleSide
        });
        
        const ripple = new THREE.Mesh(rippleGeometry, rippleMaterial);
        ripple.rotation.x = -Math.PI / 2;
        ripple.position.copy(position);
        
        // 固定在基础海平面高度，不随波浪漂浮
        ripple.position.y = CONFIG.seaBaseY + 0.15;
        
        scene.add(ripple);
        
        ripples.push({
            mesh: ripple,
            startTime: Date.now(),
            duration: isFishEntry ? 2000 : 1500,
            startRadius: 0.05,
            endRadius: isFishEntry ? 4 : 3
        });
    }

    // 更新波纹 - 固定在基础海平面
    function updateRipples() {
        const now = Date.now();
        
        for (let i = ripples.length - 1; i >= 0; i--) {
            const ripple = ripples[i];
            const elapsed = now - ripple.startTime;
            const progress = elapsed / ripple.duration;
            
            if (progress >= 1) {
                scene.remove(ripple.mesh);
                ripple.mesh.geometry.dispose();
                ripple.mesh.material.dispose();
                ripples.splice(i, 1);
            } else {
                const radius = ripple.startRadius + (ripple.endRadius - ripple.startRadius) * progress;
                const opacity = 0.95 * (1 - progress);
                
                const newGeometry = new THREE.RingGeometry(radius * 0.8, radius, 32);
                ripple.mesh.geometry.dispose();
                ripple.mesh.geometry = newGeometry;
                
                ripple.mesh.material.opacity = opacity;
                
                // 固定Y位置，不随波浪漂浮
            }
        }
    }

    // 创建鱼 - 蓝色，精细模型，直线跳跃
    function createFish(position) {
        const fishGroup = new THREE.Group();
        
        // 1. 鱼身体：椭圆形状（缩放的球体）
        const bodyGeometry = new THREE.SphereGeometry(0.4, 16, 16);
        const fishMaterial = new THREE.MeshStandardMaterial({
            color: CONFIG.fishColor,  // 蓝色
            roughness: 0.2,
            metalness: 0.5,
            emissive: 0x001133
        });
        
        const body = new THREE.Mesh(bodyGeometry, fishMaterial);
        // 缩放成椭圆：X轴拉长，Z轴稍微压缩
        body.scale.set(1.6, 0.9, 0.85);
        fishGroup.add(body);

        // 2. 鱼头：稍微大一点的椭圆
        const headGeometry = new THREE.SphereGeometry(0.35, 16, 16);
        const headMaterial = new THREE.MeshStandardMaterial({
            color: 0x0077BE,  // 稍深的蓝色
            roughness: 0.25,
            metalness: 0.45
        });
        
        const head = new THREE.Mesh(headGeometry, headMaterial);
        head.scale.set(1.1, 1.0, 1.0);
        head.position.set(-0.7, 0, 0);
        fishGroup.add(head);

        // 3. 鱼鳍：使用形状几何体
        const finShape = new THREE.Shape();
        finShape.moveTo(0, 0);
        finShape.lineTo(0.45, 0.22);
        finShape.lineTo(0, 0.45);
        finShape.lineTo(0, 0);
        
        const finGeometry = new THREE.ShapeGeometry(finShape);
        const finMaterial = new THREE.MeshStandardMaterial({
            color: 0x0077BE,
            roughness: 0.3,
            metalness: 0.4,
            side: THREE.DoubleSide
        });
        
        // 背鳍
        const dorsalFin = new THREE.Mesh(finGeometry, finMaterial);
        dorsalFin.position.set(0, 0.45, 0);
        dorsalFin.rotation.y = Math.PI / 2;
        dorsalFin.scale.set(1.1, 1.1, 1.1);
        fishGroup.add(dorsalFin);

        // 胸鳍
        const pectoralFin1 = new THREE.Mesh(finGeometry, finMaterial);
        pectoralFin1.scale.set(0.55, 0.55, 0.55);
        pectoralFin1.position.set(-0.35, 0, 0.28);
        pectoralFin1.rotation.set(Math.PI / 4, 0, 0);
        fishGroup.add(pectoralFin1);
        
        const pectoralFin2 = pectoralFin1.clone();
        pectoralFin2.position.z = -0.28;
        pectoralFin2.rotation.x = -Math.PI / 4;
        fishGroup.add(pectoralFin2);

        // 4. 鱼尾巴：使用形状几何体（不是球！）
        const tailShape = new THREE.Shape();
        tailShape.moveTo(0, 0);
        tailShape.lineTo(-0.7, 0.4);
        tailShape.lineTo(-0.7, -0.4);
        tailShape.lineTo(0, 0);
        
        const tailGeometry = new THREE.ShapeGeometry(tailShape);
        const tail = new THREE.Mesh(tailGeometry, finMaterial);
        tail.position.set(0.7, 0, 0);  // 在身体后方
        tail.scale.set(1.4, 1.4, 1.4);
        fishGroup.add(tail);

        // 5. 眼睛
        const eyeGeometry = new THREE.SphereGeometry(0.09, 8, 8);
        const eyeMaterial = new THREE.MeshStandardMaterial({
            color: 0xFFFFFF,
            emissive: 0x444444
        });
        
        const eye1 = new THREE.Mesh(eyeGeometry, eyeMaterial);
        eye1.position.set(-0.8, 0.14, 0.2);
        fishGroup.add(eye1);
        
        const eye2 = eye1.clone();
        eye2.position.z = -0.2;
        fishGroup.add(eye2);

        // 6. 瞳孔
        const pupilGeometry = new THREE.SphereGeometry(0.045, 8, 8);
        const pupilMaterial = new THREE.MeshStandardMaterial({
            color: 0x000000,
            emissive: 0x000000
        });
        
        const pupil1 = new THREE.Mesh(pupilGeometry, pupilMaterial);
        pupil1.position.set(-0.83, 0.14, 0.23);
        fishGroup.add(pupil1);
        
        const pupil2 = pupil1.clone();
        pupil2.position.z = -0.23;
        fishGroup.add(pupil2);

        // 7. 鱼鳞纹理：添加一些小的装饰
        const scaleGeometry = new THREE.SphereGeometry(0.035, 4, 4);
        const scaleMaterial = new THREE.MeshStandardMaterial({
            color: 0x87CEEB,  // 浅蓝色鳞片
            roughness: 0.1,
            metalness: 0.8
        });
        
        // 添加一些鳞片装饰
        for (let i = 0; i < 6; i++) {
            const scale = new THREE.Mesh(scaleGeometry, scaleMaterial);
            scale.position.set(
                -0.25 + i * 0.18,
                0.18 * (i % 2 === 0 ? 1 : -1),
                0.12 * (i % 3 - 1)
            );
            fishGroup.add(scale);
        }

        // 设置鱼的初始位置
        fishGroup.position.copy(position);
        fishGroup.position.y = getWaveHeightAtPosition(position.x, position.z) - 1;
        
        fishGroup.castShadow = true;
        scene.add(fishGroup);

        // 添加到鱼列表
        fishMeshes.push({
            mesh: fishGroup,
            startTime: Date.now(),
            duration: 2000,  // 2秒跳跃动画
            startPosition: position.clone(),
            jumpHeight: 3.5 + Math.random() * 2.5,  // 跳跃高度
            entryRippleCreated: false
        });
    }

    // 更新鱼动画 - 直线跳跃，不要奇怪的曲线
    function updateFishes() {
        const now = Date.now();
        
        for (let i = fishMeshes.length - 1; i >= 0; i--) {
            const fish = fishMeshes[i];
            const elapsed = now - fish.startTime;
            const progress = elapsed / fish.duration;
            
            if (progress >= 1) {
                // 动画结束，鱼消失
                scene.remove(fish.mesh);
                fish.mesh.traverse((child) => {
                    if (child.geometry) child.geometry.dispose();
                    if (child.material) child.material.dispose();
                });
                fishMeshes.splice(i, 1);
            } else {
                // 跳跃动画：使用sin曲线
                // progress: 0 -> 0.5 上升, 0.5 -> 1 下降
                const jumpProgress = Math.sin(progress * Math.PI);
                const height = jumpProgress * fish.jumpHeight;
                
                // 当前海浪高度
                const currentWaveHeight = getWaveHeightAtPosition(
                    fish.mesh.position.x, 
                    fish.mesh.position.z
                );
                
                // 直线跳跃：Z位置不变，只有Y位置变化
                // 保持在起点位置，不要移动X和Z
                fish.mesh.position.x = fish.startPosition.x;
                fish.mesh.position.z = fish.startPosition.z;
                
                // Y位置：跳跃高度
                if (progress < 0.5) {
                    // 上升阶段
                    fish.mesh.position.y = currentWaveHeight + height;
                } else {
                    // 下降阶段
                    const fallProgress = (progress - 0.5) * 2;
                    const targetY = currentWaveHeight - 1.2;
                    const startY = currentWaveHeight + fish.jumpHeight;
                    fish.mesh.position.y = startY + (targetY - startY) * fallProgress;
                    
                    // 当鱼快要入水时（fallProgress > 0.7），创建白色波纹
                    if (fallProgress > 0.7 && !fish.entryRippleCreated) {
                        createRipple(
                            new THREE.Vector3(
                                fish.mesh.position.x, 
                                CONFIG.seaBaseY, 
                                fish.mesh.position.z
                            ),
                            true  // 鱼入水
                        );
                        fish.entryRippleCreated = true;
                    }
                }
                
                // 鱼的旋转：面向正前方（Z负方向）
                // 默认X轴是鱼的长度方向
                fish.mesh.rotation.y = 0;  // 不旋转，保持直线
                
                // 身体倾斜：跳跃过程中身体倾斜
                fish.mesh.rotation.x = jumpProgress * 0.5;
                
                // 尾巴摆动动画
                const tailSwing = Math.sin(progress * Math.PI * 10) * 0.35;
                fish.mesh.children.forEach((child, index) => {
                    // 尾巴是第5个子对象（索引从0开始）
                    if (index === 5) {  // 尾巴
                        child.rotation.y = tailSwing;
                    }
                    // 胸鳍摆动
                    if (index === 3 || index === 4) {  // 胸鳍
                        child.rotation.z = Math.sin(progress * Math.PI * 7) * 0.25;
                    }
                });
            }
        }
    }

    // 更新鱼竿抖动动画
    function updateRodAnimation() {
        if (!rodShakeAnimation) return;
        
        const now = Date.now();
        const elapsed = now - rodShakeAnimation.startTime;
        const progress = elapsed / rodShakeAnimation.duration;
        
        if (progress >= 1) {
            fishingRod.rotation.x = rodShakeAnimation.originalRotation.x;
            rodShakeAnimation = null;
        } else {
            const shakeProgress = Math.sin(progress * Math.PI * 6);
            const shakeAmount = 0.1 * (1 - progress);
            
            fishingRod.rotation.x = rodShakeAnimation.originalRotation.x + shakeProgress * shakeAmount;
        }
    }

    // 更新浮标抖动动画
    function updateBobberShakeAnimation() {
        if (!bobberShakeAnimation) return;
        
        const now = Date.now();
        const elapsed = now - bobberShakeAnimation.startTime;
        const progress = elapsed / bobberShakeAnimation.duration;
        
        if (progress >= 1) {
            bobberShakeAnimation = null;
        } else {
            const shakeProgress = Math.sin(progress * Math.PI * 10);
            const shakeAmount = 0.5 * (1 - progress);
            
            const waveHeight = getWaveHeightAtPosition(bobber.basePosition.x, bobber.basePosition.z);
            const baseY = waveHeight + CONFIG.bobberRadius * 2;
            
            bobber.mesh.position.y = baseY + shakeProgress * shakeAmount;
            bobber.mesh.position.x = bobber.basePosition.x + Math.cos(progress * Math.PI * 8) * shakeAmount * 0.4;
        }
    }

    // 动画循环
    function animate() {
        requestAnimationFrame(animate);
        
        // 更新波浪
        updateWaves();
        
        // 更新波纹
        updateRipples();
        
        // 更新鱼
        updateFishes();
        
        // 更新鱼竿动画
        updateRodAnimation();
        
        // 更新浮标抖动动画
        updateBobberShakeAnimation();
        
        // 渲染
        renderer.render(scene, camera);
    }

    // 启动
    window.addEventListener('load', init);
})();
