// 初始化Socket.IO连接
const socket = io();
let currentStream = null;
let currentMode = 'login';
let capturedImageData = null;
let isRecognizing = false;

// DOM元素
const modeButtons = document.querySelectorAll('.mode-btn');
const loginModes = document.querySelectorAll('.login-mode');
const loginVideo = document.getElementById('loginVideo');
const registerVideo = document.getElementById('registerVideo');
const loginCanvas = document.getElementById('loginCanvas');
const registerCanvas = document.getElementById('registerCanvas');
const startLoginBtn = document.getElementById('startLogin');
const capturePhotoBtn = document.getElementById('capturePhoto');
const registerUserBtn = document.getElementById('registerUser');
const userNameInput = document.getElementById('userName');
const statusMessage = document.getElementById('statusMessage');
const loadingSpinner = document.getElementById('loadingSpinner');

// 初始化
document.addEventListener('DOMContentLoaded', function() {
    console.log('PersonaGPT登录系统初始化');
    setupEventListeners();
    setupCamera();
    addDebugButton(); // 添加调试按钮
});

// 设置事件监听器
function setupEventListeners() {
    // 模式切换
    modeButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.mode;
            switchMode(mode);
        });
    });

    // 开始登录
    if (startLoginBtn) {
        startLoginBtn.addEventListener('click', startFaceLogin);
    }

    // 拍摄照片
    if (capturePhotoBtn) {
        capturePhotoBtn.addEventListener('click', capturePhoto);
    }

    // 注册用户
    if (registerUserBtn) {
        registerUserBtn.addEventListener('click', registerUser);
    }

    // 用户名输入
    if (userNameInput) {
        userNameInput.addEventListener('input', function() {
            if (this.value.trim() && capturedImageData) {
                registerUserBtn.disabled = false;
            } else {
                registerUserBtn.disabled = true;
            }
        });
    }
}

// 切换模式
function switchMode(mode) {
    console.log(`切换到${mode}模式`);
    currentMode = mode;

    // 更新按钮状态
    modeButtons.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    // 更新显示内容
    loginModes.forEach(modeDiv => {
        modeDiv.classList.toggle('active', modeDiv.id === `${mode}-mode`);
    });

    // 重新设置摄像头
    setupCamera();

    showMessage('info', `已切换到${mode === 'login' ? '登录' : '注册'}模式`);
}

// 设置摄像头
async function setupCamera() {
    try {
        console.log('开始设置摄像头...');

        // 停止现有流
        if (currentStream) {
            currentStream.getTracks().forEach(track => track.stop());
        }

        // 获取摄像头权限
        currentStream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: 640,
                height: 480,
                facingMode: 'user'
            }
        });

        console.log('摄像头权限获取成功');

        // 根据模式设置视频源
        const video = currentMode === 'login' ? loginVideo : registerVideo;
        if (video) {
            video.srcObject = currentStream;
            video.onloadedmetadata = () => {
                video.play();
                console.log(`${currentMode}模式摄像头已就绪`);
            };
        }

    } catch (error) {
        console.error('摄像头访问失败:', error);
        showMessage('error', '无法访问摄像头，请检查权限设置');
    }
}

// 开始人脸登录
function startFaceLogin() {
    if (isRecognizing) {
        console.log('已在识别中，跳过');
        return;
    }

    console.log('开始人脸登录识别');
    isRecognizing = true;
    startLoginBtn.disabled = true;
    startLoginBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 识别中...';
    showLoading('正在识别您的面部特征...');

    // 开始连续识别
    const recognitionInterval = setInterval(() => {
        captureAndRecognize();
    }, 2000); // 改为2秒一次，减少频率

    // 30秒后超时
    setTimeout(() => {
        if (isRecognizing) {
            console.log('识别超时');
            clearInterval(recognitionInterval);
            stopFaceLogin();
            showMessage('error', '识别超时，请重试');
        }
    }, 30000);

    // 存储间隔ID以便停止
    startLoginBtn.recognitionInterval = recognitionInterval;
}

// 停止人脸登录
function stopFaceLogin() {
    console.log('停止人脸登录');
    isRecognizing = false;
    startLoginBtn.disabled = false;
    startLoginBtn.innerHTML = '<i class="fas fa-user-check"></i> 开始登录';
    hideLoading();

    if (startLoginBtn.recognitionInterval) {
        clearInterval(startLoginBtn.recognitionInterval);
    }
}

// 捕获并识别
function captureAndRecognize() {
    if (!loginVideo || !currentStream) {
        console.log('摄像头或视频流不可用');
        return;
    }

    console.log('捕获并识别人脸...');

    const canvas = loginCanvas;
    const ctx = canvas.getContext('2d');

    canvas.width = loginVideo.videoWidth;
    canvas.height = loginVideo.videoHeight;

    ctx.drawImage(loginVideo, 0, 0);

    const imageData = canvas.toDataURL('image/jpeg', 0.8);

    console.log('发送人脸识别请求，图像数据长度:', imageData.length);

    // 发送给服务器识别
    socket.emit('face_login', { image: imageData });
}

// 拍摄照片
function capturePhoto() {
    if (!registerVideo || !currentStream) {
        showMessage('error', '摄像头未就绪，请稍后重试');
        return;
    }

    console.log('拍摄注册照片...');

    const canvas = registerCanvas;
    const ctx = canvas.getContext('2d');

    canvas.width = registerVideo.videoWidth;
    canvas.height = registerVideo.videoHeight;

    ctx.drawImage(registerVideo, 0, 0);

    capturedImageData = canvas.toDataURL('image/jpeg', 0.8);

    console.log('照片拍摄成功，数据长度:', capturedImageData.length);

    // 显示拍摄成功
    showMessage('success', '照片拍摄成功！请输入姓名后完成注册');

    // 检查是否可以启用注册按钮
    if (userNameInput && userNameInput.value.trim()) {
        registerUserBtn.disabled = false;
    }

    // 视觉反馈
    addCameraFlash();
}

// 注册用户
function registerUser() {
    const name = userNameInput.value.trim();

    if (!name) {
        showMessage('error', '请输入您的姓名');
        return;
    }

    if (!capturedImageData) {
        showMessage('error', '请先拍摄照片');
        return;
    }

    console.log(`开始注册用户: ${name}`);

    registerUserBtn.disabled = true;
    registerUserBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 注册中...';
    showLoading('正在注册用户，请稍候...');

    // 发送注册请求
    socket.emit('register_face', {
        name: name,
        image: capturedImageData
    });
}

// 添加拍照闪光效果
function addCameraFlash() {
    const flash = document.createElement('div');
    flash.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: white;
        z-index: 9999;
        opacity: 0.8;
        pointer-events: none;
    `;

    document.body.appendChild(flash);

    setTimeout(() => {
        flash.style.opacity = '0';
        flash.style.transition = 'opacity 0.3s';
        setTimeout(() => {
            if (document.body.contains(flash)) {
                document.body.removeChild(flash);
            }
        }, 300);
    }, 100);
}

// 添加调试按钮（开发阶段使用）
function addDebugButton() {
    const debugBtn = document.createElement('button');
    debugBtn.textContent = '🔧 测试跳转';
    debugBtn.style.cssText = `
        position: fixed;
        top: 10px;
        right: 10px;
        padding: 8px 12px;
        background: #ff6b6b;
        color: white;
        border: none;
        border-radius: 5px;
        cursor: pointer;
        z-index: 9999;
        font-size: 12px;
        box-shadow: 0 2px 5px rgba(0,0,0,0.2);
    `;
    debugBtn.onclick = function() {
        console.log('手动测试跳转到仪表盘');
        window.location.href = '/dashboard';
    };
    document.body.appendChild(debugBtn);
}

// Socket事件处理 - 增强版
socket.on('connect', function() {
    console.log('✅ Socket.IO 连接成功');
});

socket.on('disconnect', function() {
    console.log('❌ Socket.IO 连接断开');
});

socket.on('connect_error', function(error) {
    console.error('🔥 Socket.IO 连接错误:', error);
    showMessage('error', 'Socket连接失败，请刷新页面重试');
});

socket.on('login_success', function(data) {
    console.log('🎉 收到登录成功事件:', data);

    stopFaceLogin();

    if (!data || !data.user_data) {
        console.error('⚠️ 登录成功但数据不完整:', data);
        showMessage('error', '登录数据异常，请重试');
        return;
    }

    showMessage('success', `欢迎回来，${data.user_data.name}！正在跳转...`);

    console.log('🚀 准备跳转到确认登录页面...');

    setTimeout(() => {
        console.log('📍 执行跳转操作');
        // 使用确认登录路由
        window.location.href = data.redirect_url;
    }, 1500);
});

socket.on('login_failed', function(data) {
    console.log('❌ 登录失败:', data);
    stopFaceLogin();
    showMessage('error', data.message || '登录失败，未识别到用户');
});

socket.on('login_error', function(data) {
    console.error('🔥 登录错误:', data);
    stopFaceLogin();
    showMessage('error', '登录过程中发生错误：' + data.error);
});

socket.on('registration_success', function(data) {
    console.log('✅ 注册成功:', data);
    registerUserBtn.disabled = false;
    registerUserBtn.innerHTML = '<i class="fas fa-user-plus"></i> 注册用户';
    hideLoading();
    showMessage('success', data.message);

    // 清空表单
    userNameInput.value = '';
    capturedImageData = null;

    setTimeout(() => {
        switchMode('login');
        showMessage('info', '注册成功！现在可以使用人脸登录了');
    }, 2000);
});

socket.on('registration_failed', function(data) {
    console.log('❌ 注册失败:', data);
    registerUserBtn.disabled = false;
    registerUserBtn.innerHTML = '<i class="fas fa-user-plus"></i> 注册用户';
    hideLoading();
    showMessage('error', data.message || '注册失败，请重试');
});

socket.on('registration_error', function(data) {
    console.error('🔥 注册错误:', data);
    registerUserBtn.disabled = false;
    registerUserBtn.innerHTML = '<i class="fas fa-user-plus"></i> 注册用户';
    hideLoading();
    showMessage('error', '注册过程中发生错误：' + data.error);
});

// 显示消息
function showMessage(type, message) {
    if (!statusMessage) {
        console.log(`消息 [${type}]: ${message}`);
        return;
    }

    statusMessage.className = `status-message ${type}`;
    statusMessage.textContent = message;
    statusMessage.style.display = 'block';

    console.log(`📢 显示消息 [${type}]: ${message}`);

    // 自动隐藏
    setTimeout(() => {
        if (statusMessage) {
            statusMessage.style.display = 'none';
        }
    }, 5000);
}

// 显示加载状态
function showLoading(message) {
    if (!loadingSpinner) {
        console.log(`加载状态: ${message}`);
        return;
    }

    loadingSpinner.style.display = 'flex';
    if (message) {
        const spanElement = loadingSpinner.querySelector('span');
        if (spanElement) {
            spanElement.textContent = message;
        }
    }

    console.log(`⏳ 显示加载状态: ${message}`);
}

// 隐藏加载状态
function hideLoading() {
    if (loadingSpinner) {
        loadingSpinner.style.display = 'none';
        console.log('✅ 隐藏加载状态');
    }
}

// AI助手交互
document.addEventListener('DOMContentLoaded', function() {
    const aiAssistant = document.getElementById('aiAssistant');

    if (aiAssistant) {
        console.log('🤖 初始化AI助手');

        // AI助手欢迎消息
        setTimeout(() => {
            const messages = [
                '👋 您好！我是PersonaGPT AI助手',
                '🎯 准备好开始您的数字人格之旅了吗？',
                '🚀 让我们一起探索您的独特个性！'
            ];

            let currentMessage = 0;
            const messageElement = aiAssistant.querySelector('.assistant-message');

            const showNextMessage = () => {
                if (currentMessage < messages.length) {
                    const p = document.createElement('p');
                    p.textContent = messages[currentMessage];
                    p.style.opacity = '0';
                    p.style.animation = 'fadeInUp 0.5s ease-out forwards';

                    if (messageElement) {
                        messageElement.appendChild(p);
                    }
                    currentMessage++;

                    if (currentMessage < messages.length) {
                        setTimeout(showNextMessage, 2000);
                    }
                }
            };

            // 清空初始消息
            if (messageElement) {
                messageElement.innerHTML = '';
                showNextMessage();
            }
        }, 3000);

        // 添加点击交互
        aiAssistant.addEventListener('click', function() {
            const tips = [
                '💡 小提示：确保光线充足，面部清晰可见',
                '🔒 您的面部数据经过加密处理，绝对安全',
                '⚡ 首次注册后，登录只需1秒钟',
                '🎨 登录后可体验AI人格分析功能'
            ];

            const randomTip = tips[Math.floor(Math.random() * tips.length)];
            const messageElement = aiAssistant.querySelector('.assistant-message');

            if (messageElement) {
                // 添加新消息
                const p = document.createElement('p');
                p.textContent = randomTip;
                p.style.opacity = '0';
                p.style.animation = 'fadeInUp 0.5s ease-out forwards';

                messageElement.appendChild(p);

                // 保持最多3条消息
                const messages = messageElement.querySelectorAll('p');
                if (messages.length > 3) {
                    messageElement.removeChild(messages[0]);
                }
            }
        });
    }
});

// 添加CSS动画
const style = document.createElement('style');
style.textContent = `
    @keyframes fadeInUp {
        from {
            opacity: 0;
            transform: translateY(10px);
        }
        to {
            opacity: 1;
            transform: translateY(0);
        }
    }

    .status-message {
        padding: 10px 15px;
        border-radius: 5px;
        margin: 10px 0;
        font-weight: 500;
        animation: slideIn 0.3s ease-out;
    }

    .status-message.success {
        background: #d4edda;
        color: #155724;
        border: 1px solid #c3e6cb;
    }

    .status-message.error {
        background: #f8d7da;
        color: #721c24;
        border: 1px solid #f5c6cb;
    }

    .status-message.info {
        background: #d1ecf1;
        color: #0c5460;
        border: 1px solid #bee5eb;
    }

    @keyframes slideIn {
        from {
            opacity: 0;
            transform: translateY(-10px);
        }
        to {
            opacity: 1;
            transform: translateY(0);
        }
    }
`;
document.head.appendChild(style);

// 页面卸载时清理资源
window.addEventListener('beforeunload', function() {
    console.log('🧹 清理页面资源');
    if (currentStream) {
        currentStream.getTracks().forEach(track => track.stop());
    }

    if (isRecognizing) {
        stopFaceLogin();
    }
});

// 页面可见性变化处理
document.addEventListener('visibilitychange', function() {
    if (document.hidden && isRecognizing) {
        console.log('⏸️ 页面隐藏，暂停识别');
        stopFaceLogin();
        showMessage('info', '页面隐藏，已暂停人脸识别');
    }
});

console.log('✅ PersonaGPT main.js 加载完成');
