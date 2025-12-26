// 初始化Socket.IO连接
const socket = io({
    transports: ['websocket', 'polling'],
    timeout: 10000,
    reconnection: true,
    reconnectionAttempts: 5
});

// 全局变量
let currentSection = 'dashboard';
let analysisStream = null;
let isAnalyzing = false;
let analysisInterval = null;
let emotionChart = null;
let personalityDNAChart = null;
let chatCount = 0;
let emotionCount = 0;

// DOM元素
const navItems = document.querySelectorAll('.nav-item');
const sections = document.querySelectorAll('.dashboard-section');
const analysisVideo = document.getElementById('analysisVideo');
const analysisCanvas = document.getElementById('analysisCanvas');
const startAnalysisBtn = document.getElementById('startAnalysis');
const stopAnalysisBtn = document.getElementById('stopAnalysis');
const chatMessages = document.getElementById('chatMessages');
const chatInput = document.getElementById('chatInput');
const chatForm = document.getElementById('chatForm');
const sendMessageBtn = document.getElementById('sendMessage');
const quickBtns = document.querySelectorAll('.quick-btn');
const clearChatBtn = document.getElementById('clearChat');
const refreshProfileBtn = document.getElementById('refreshProfile');

// 初始化
document.addEventListener('DOMContentLoaded', function() {
    console.log('PersonaGPT Dashboard 初始化');

    // 延迟初始化避免阻塞
    setTimeout(() => {
        hideLoadingOverlay();
        setupEventListeners();
        loadDashboardData();
        initializeAnimations();

        // 延迟加载图表
        setTimeout(setupCharts, 1000);
    }, 500);
});

// 隐藏加载覆盖层
function hideLoadingOverlay() {
    const overlay = document.getElementById('loadingOverlay');
    if (overlay) {
        overlay.classList.add('hidden');
        setTimeout(() => {
            overlay.style.display = 'none';
        }, 500);
    }
}

// 设置事件监听器
function setupEventListeners() {
    try {
        // 导航菜单
        navItems.forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                const targetSection = item.dataset.section || item.getAttribute('href').substring(1);
                switchSection(targetSection);
            });
        });

        // 实时分析按钮
        if (startAnalysisBtn) {
            startAnalysisBtn.addEventListener('click', startRealTimeAnalysis);
        }
        if (stopAnalysisBtn) {
            stopAnalysisBtn.addEventListener('click', stopRealTimeAnalysis);
        }

        // 聊天功能 - 使用表单提交
        if (chatForm) {
            chatForm.addEventListener('submit', (e) => {
                e.preventDefault();
                sendChatMessage();
            });
        }

        // 聊天输入框回车事件
        if (chatInput) {
            chatInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendChatMessage();
                }
            });
        }

        // 快捷按钮
        quickBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const message = btn.dataset.message;
                if (message && chatInput) {
                    chatInput.value = message;
                    sendChatMessage();
                }
            });
        });

        // 清空聊天
        if (clearChatBtn) {
            clearChatBtn.addEventListener('click', clearChatHistory);
        }

        // 刷新人格档案
        if (refreshProfileBtn) {
            refreshProfileBtn.addEventListener('click', loadPersonalityProfile);
        }

        console.log('事件监听器设置完成');
    } catch (error) {
        console.error('事件监听器设置失败:', error);
    }
}

// 切换页面section
function switchSection(sectionName) {
    if (currentSection === sectionName) return;

    console.log(`切换到: ${sectionName}`);
    currentSection = sectionName;

    // 更新导航状态
    navItems.forEach(item => {
        const href = item.dataset.section || item.getAttribute('href').substring(1);
        item.classList.toggle('active', href === sectionName);
    });

    // 更新内容显示
    sections.forEach(section => {
        section.classList.toggle('active', section.id === sectionName);
    });

    // 特殊处理
    handleSectionSwitch(sectionName);
}

// 处理section切换的特殊逻辑
function handleSectionSwitch(sectionName) {
    switch(sectionName) {
        case 'analysis':
            if (!analysisStream) {
                setTimeout(setupAnalysisCamera, 500);
            }
            break;
        case 'profile':
            setTimeout(loadPersonalityProfile, 500);
            break;
        case 'chat':
            setTimeout(() => {
                if (chatInput) chatInput.focus();
            }, 500);
            break;
        default:
            break;
    }
}

// 设置分析摄像头
async function setupAnalysisCamera() {
    if (!analysisVideo) {
        console.warn('分析视频元素不存在');
        return;
    }

    try {
        console.log('设置分析摄像头...');

        // 先停止现有流
        if (analysisStream) {
            analysisStream.getTracks().forEach(track => track.stop());
        }

        analysisStream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: { ideal: 640, max: 640 },
                height: { ideal: 480, max: 480 },
                facingMode: 'user',
                frameRate: { ideal: 15, max: 30 }
            }
        });

        analysisVideo.srcObject = analysisStream;

        analysisVideo.onloadedmetadata = () => {
            analysisVideo.play().then(() => {
                console.log('分析摄像头已就绪');
                updateAnalysisStatus('摄像头已就绪');
            }).catch(e => {
                console.error('视频播放失败:', e);
            });
        };

    } catch (error) {
        console.error('分析摄像头设置失败:', error);
        showNotification('error', '无法访问摄像头，请检查权限设置');
        updateAnalysisStatus('摄像头访问失败');
    }
}

// 更新分析状态
function updateAnalysisStatus(status) {
    const statusElement = document.getElementById('analysisStatus');
    if (statusElement) {
        statusElement.innerHTML = `<span>状态：${status}</span>`;
    }
}

// 开始实时分析
function startRealTimeAnalysis() {
    if (isAnalyzing || !analysisStream) {
        if (!analysisStream) {
            showNotification('error', '请先设置摄像头');
            setupAnalysisCamera();
        }
        return;
    }

    console.log('开始实时分析');
    isAnalyzing = true;

    // 更新按钮状态
    if (startAnalysisBtn) {
        startAnalysisBtn.disabled = true;
        startAnalysisBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 分析中...';
    }
    if (stopAnalysisBtn) {
        stopAnalysisBtn.disabled = false;
    }

    updateAnalysisStatus('分析中...');

    // 开始分析循环 - 降低频率避免卡顿
    analysisInterval = setInterval(() => {
        captureAndAnalyze();
    }, 3000); // 3秒一次

    showNotification('success', '实时人格分析已开始');
}

// 停止实时分析
function stopRealTimeAnalysis() {
    console.log('停止实时分析');
    isAnalyzing = false;

    // 清除分析间隔
    if (analysisInterval) {
        clearInterval(analysisInterval);
        analysisInterval = null;
    }

    // 更新按钮状态
    if (startAnalysisBtn) {
        startAnalysisBtn.disabled = false;
        startAnalysisBtn.innerHTML = '<i class="fas fa-play"></i> 开始分析';
    }
    if (stopAnalysisBtn) {
        stopAnalysisBtn.disabled = true;
    }

    updateAnalysisStatus('已停止');
    showNotification('info', '实时分析已停止');
}

// 捕获并分析（改进版）
function captureAndAnalyze() {
    if (!analysisVideo || !isAnalyzing || !analysisStream) {
        console.warn('分析条件不满足');
        return;
    }

    // 检查视频是否准备就绪
    if (analysisVideo.videoWidth === 0 || analysisVideo.videoHeight === 0) {
        console.warn('视频尚未准备好，跳过本次分析');
        return;
    }

    try {
        const canvas = analysisCanvas;
        if (!canvas) {
            console.warn('分析画布不存在');
            return;
        }

        const ctx = canvas.getContext('2d');
        canvas.width = analysisVideo.videoWidth;
        canvas.height = analysisVideo.videoHeight;

        ctx.drawImage(analysisVideo, 0, 0);
        const imageData = canvas.toDataURL('image/jpeg', 0.7);

        console.log('发送分析请求，图像尺寸:', canvas.width, 'x', canvas.height);
        socket.emit('analyze_personality', { image: imageData });

        emotionCount++;
        updateStatCard('emotionCount', emotionCount);

    } catch (error) {
        console.error('捕获分析失败:', error);
        showNotification('error', '图像捕获失败: ' + error.message);
    }
}

// 更新实时分析数据（改进版）
function updateRealTimeAnalysis(data) {
    try {
        console.log('🔍 完整接收数据:', JSON.stringify(data, null, 2));
        console.log('🔍 personality_traits 字段:', data.personality_traits);
        console.log('🔍 personality_traits 类型:', typeof data.personality_traits);

        console.log('更新实时分析数据:', data);

        // 更新情感标签
        const emotionLabel = document.getElementById('emotionLabel');
        if (emotionLabel && data.emotion) {
            emotionLabel.textContent = getEmotionText(data.emotion);
        }

        // 更新置信度条
        const emotionMeterFill = document.getElementById('emotionMeterFill');
        if (emotionMeterFill && data.confidence) {
            emotionMeterFill.style.width = data.confidence + '%';
        }

        // ✅ 新增：更新人格特征变化数据
        if (data.personality_traits) {
            updatePersonalityTraits(data.personality_traits);
        }

        // 更新AI洞察
        if (data.personality_insight) {
            const aiInsights = document.getElementById('aiInsights');
            if (aiInsights) {
                aiInsights.innerHTML = `
                    <div class="insight-item">
                        <i class="fas fa-lightbulb"></i>
                        <span>${data.personality_insight}</span>
                    </div>
                    <div class="insight-item">
                        <i class="fas fa-clock"></i>
                        <span>分析时间: ${new Date().toLocaleTimeString()}</span>
                    </div>
                `;
            }
        }

        // 更新仪表盘页面的情感显示
        if (data.emotion && data.confidence) {
            updateCurrentEmotion(data.emotion, data.confidence, data.personality_insight || '');
        }

        // 更新分析状态
        updateAnalysisStatus('分析中...');

        // 定期更新情感统计图表（每10次分析更新一次）
        if (emotionCount % 10 === 0) {
            socket.emit('get_emotion_statistics');
        }

    } catch (error) {
        console.error('更新实时分析数据失败:', error);
    }
}

// ✅ 新增：更新人格特征变化
function updatePersonalityTraits(traits) {
    try {
        console.log('更新人格特征:', traits);

        // 更新外向性
        if (traits.extroversion !== undefined) {
            const extroversionBar = document.getElementById('extroversionBar');
            const extroversionValue = document.getElementById('extroversionValue');
            if (extroversionBar && extroversionValue) {
                const percentage = Math.round(traits.extroversion * 100);
                extroversionBar.style.width = percentage + '%';
                extroversionValue.textContent = percentage + '%';
            }
        }

        // 更新开放性
        if (traits.openness !== undefined) {
            const opennessBar = document.getElementById('opennessBar');
            const opennessValue = document.getElementById('opennessValue');
            if (opennessBar && opennessValue) {
                const percentage = Math.round(traits.openness * 100);
                opennessBar.style.width = percentage + '%';
                opennessValue.textContent = percentage + '%';
            }
        }

        // 更新情感稳定性
        if (traits.emotional_stability !== undefined) {
            const stabilityBar = document.getElementById('stabilityBar');
            const stabilityValue = document.getElementById('stabilityValue');
            if (stabilityBar && stabilityValue) {
                const percentage = Math.round(traits.emotional_stability * 100);
                stabilityBar.style.width = percentage + '%';
                stabilityValue.textContent = percentage + '%';
            }
        }

        // 添加变化动画效果
        const traitBars = document.querySelectorAll('.trait-fill');
        traitBars.forEach(bar => {
            bar.style.transition = 'width 0.8s ease-in-out';
        });

        console.log('人格特征更新完成');
    } catch (error) {
        console.error('更新人格特征失败:', error);
    }
}

// 获取情感中文文本
function getEmotionText(emotion) {
    const texts = {
        'happy': '快乐',
        'sad': '悲伤',
        'angry': '愤怒',
        'fear': '恐惧',
        'surprise': '惊讶',
        'disgust': '厌恶',
        'neutral': '中性'
    };
    return texts[emotion] || '未知';
}
// 发送聊天消息
function sendChatMessage() {
    if (!chatInput) return;

    const message = chatInput.value.trim();
    if (!message) return;

    console.log('发送聊天消息:', message);

    // 添加用户消息到聊天界面
    addChatMessage('user', message);

    // 清空输入框
    chatInput.value = '';

    // 禁用发送按钮防止重复发送
    if (sendMessageBtn) {
        sendMessageBtn.disabled = true;
        sendMessageBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';
    }

    // 发送给服务器
    socket.emit('chat_with_persona', { message: message });

    // 显示AI正在思考
    showTypingIndicator();
    showChatStatus('AI正在思考中...');

    chatCount++;
    updateStatCard('chatCount', chatCount);
}

// 添加聊天消息
function addChatMessage(sender, message, timestamp = null) {
    if (!chatMessages) return;

    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${sender}-message`;

    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    avatar.innerHTML = sender === 'user'
        ? '<i class="fas fa-user"></i>'
        : '<i class="fas fa-robot"></i>';

    const content = document.createElement('div');
    content.className = 'message-content';

    const messageText = document.createElement('p');
    messageText.textContent = message;
    content.appendChild(messageText);

    const time = document.createElement('span');
    time.className = 'message-time';
    time.textContent = timestamp || new Date().toLocaleTimeString();
    content.appendChild(time);

    messageDiv.appendChild(avatar);
    messageDiv.appendChild(content);

    // 初始样式
    messageDiv.style.opacity = '0';
    messageDiv.style.transform = 'translateY(20px)';

    chatMessages.appendChild(messageDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;

    // 添加消息动画
    setTimeout(() => {
        messageDiv.style.opacity = '1';
        messageDiv.style.transform = 'translateY(0)';
    }, 10);
}

// 显示打字指示器
function showTypingIndicator() {
    if (!chatMessages) return;

    // 移除现有的指示器
    removeTypingIndicator();

    const indicator = document.createElement('div');
    indicator.className = 'message ai-message typing-indicator';
    indicator.innerHTML = `
        <div class="message-avatar">
            <i class="fas fa-robot"></i>
        </div>
        <div class="message-content">
            <div class="typing-dots">
                <span></span>
                <span></span>
                <span></span>
            </div>
        </div>
    `;

    chatMessages.appendChild(indicator);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// 移除打字指示器
function removeTypingIndicator() {
    const indicator = document.querySelector('.typing-indicator');
    if (indicator) {
        indicator.remove();
    }
}

// 显示聊天状态
function showChatStatus(status) {
    const statusBar = document.getElementById('chatStatusBar');
    if (statusBar) {
        statusBar.innerHTML = `<span>${status}</span>`;
        statusBar.style.display = 'block';

        setTimeout(() => {
            statusBar.style.display = 'none';
        }, 3000);
    }
}

// 清空聊天历史
function clearChatHistory() {
    if (confirm('确定要清空所有聊天记录吗？')) {
        if (chatMessages) {
            chatMessages.innerHTML = `
                <div class="message ai-message">
                    <div class="message-avatar">
                        <i class="fas fa-robot"></i>
                    </div>
                    <div class="message-content">
                        <p>聊天记录已清空。您好！我是您的数字分身，有什么可以帮助您的吗？</p>
                        <span class="message-time">${new Date().toLocaleTimeString()}</span>
                    </div>
                </div>
            `;
        }
        showNotification('info', '聊天记录已清空');
    }
}

// 加载人格档案
function loadPersonalityProfile() {
    console.log('加载人格档案...');

    if (refreshProfileBtn) {
        refreshProfileBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 分析中...';
        refreshProfileBtn.disabled = true;
    }

    // 请求人格DNA数据
    socket.emit('get_personality_dna');
}

// 渲染人格DNA
function renderPersonalityDNA(data) {
    try {
        console.log('渲染人格DNA:', data);

        // 更新人格类型
        const personalityType = document.getElementById('personalityType');
        const personalityDescription = document.getElementById('personalityDescription');

        if (personalityType && data.personality_type) {
            personalityType.textContent = data.personality_type;
        }

        if (personalityDescription && data.strengths) {
            personalityDescription.textContent = data.strengths.join('，');
        }

        // 更新DNA可视化
        const dnaChart = document.getElementById('dnaChart');
        if (dnaChart && data.dna_sequence) {
            renderDNAVisualization(dnaChart, data.dna_sequence);
        }

        // 更新成长建议
        const growthSuggestions = document.getElementById('growthSuggestions');
        if (growthSuggestions && data.growth_areas) {
            growthSuggestions.innerHTML = data.growth_areas.map(suggestion => `
                <div class="suggestion-item">
                    <i class="fas fa-check"></i>
                    <span>${suggestion}</span>
                </div>
            `).join('');
        }

    } catch (error) {
        console.error('渲染人格DNA失败:', error);
    }
}

// DNA可视化渲染
function renderDNAVisualization(container, dnaData) {
    try {
        const dnaEntries = Object.entries(dnaData);

        container.innerHTML = `
            <div class="dna-bars">
                ${dnaEntries.map(([gene, value]) => `
                    <div class="dna-bar-item">
                        <span class="gene-label">${gene}</span>
                        <div class="gene-bar">
                            <div class="gene-fill" style="width: ${(value * 100).toFixed(1)}%"></div>
                        </div>
                        <span class="gene-value">${(value * 100).toFixed(1)}%</span>
                    </div>
                `).join('')}
            </div>
        `;
    } catch (error) {
        console.error('DNA可视化渲染失败:', error);
        container.innerHTML = '<p>DNA数据渲染失败</p>';
    }
}

// 添加AI洞察
function addAIInsight(insight) {
    const aiInsights = document.getElementById('aiInsights');
    if (aiInsights) {
        const insightDiv = document.createElement('div');
        insightDiv.className = 'insight-item';
        insightDiv.innerHTML = `
            <i class="fas fa-lightbulb"></i>
            <span>${insight}</span>
        `;

        aiInsights.appendChild(insightDiv);

        // 限制洞察数量
        const insights = aiInsights.querySelectorAll('.insight-item');
        if (insights.length > 5) {
            insights[0].remove();
        }
    }
}

// 设置图表
function setupCharts() {
    if (typeof Chart === 'undefined') {
        console.log('Chart.js 尚未加载，延迟初始化图表');
        setTimeout(setupCharts, 1000);
        return;
    }

    try {
        setupEmotionChart();
        console.log('图表初始化完成');
    } catch (error) {
        console.error('图表设置失败:', error);
    }
}

// 设置情感图表（改进版）
function setupEmotionChart() {
    const emotionCtx = document.getElementById('emotionChart');
    if (!emotionCtx) return;

    try {
        // 先请求真实的情感统计数据
        socket.emit('get_emotion_statistics');

        // 使用默认数据初始化图表
        createEmotionChart(emotionCtx, {
            'neutral': 40,
            'happy': 25,
            'surprise': 15,
            'sad': 10,
            'fear': 6,
            'angry': 4
        });

        console.log('情感图表初始化完成');
    } catch (error) {
        console.error('图表设置失败:', error);
    }
}

// 创建情感图表
function createEmotionChart(ctx, emotionData) {
    try {
        const labels = [];
        const data = [];
        const colors = [];

        const emotionConfig = {
            'happy': { label: '快乐', color: '#43e97b' },
            'sad': { label: '悲伤', color: '#4facfe' },
            'angry': { label: '愤怒', color: '#f5576c' },
            'fear': { label: '恐惧', color: '#764ba2' },
            'surprise': { label: '惊讶', color: '#f093fb' },
            'disgust': { label: '厌恶', color: '#6c757d' },
            'neutral': { label: '中性', color: '#667eea' }
        };

        // 处理情感数据
        Object.entries(emotionData).forEach(([emotion, percentage]) => {
            const config = emotionConfig[emotion] || { label: emotion, color: '#999' };
            labels.push(config.label);
            data.push(percentage);
            colors.push(config.color);
        });

        // 销毁现有图表
        if (emotionChart) {
            emotionChart.destroy();
        }

        emotionChart = new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: data,
                    backgroundColor: colors,
                    borderWidth: 0,
                    hoverOffset: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            padding: 20,
                            font: {
                                size: 12
                            }
                        }
                    },
                    tooltip: {
                        callbacks: {
                            label: function(context) {
                                return context.label + ': ' + context.parsed + '%';
                            }
                        }
                    }
                },
                animation: {
                    animateScale: true,
                    animateRotate: true,
                    duration: 1000
                }
            }
        });

        console.log('情感图表创建成功，数据:', emotionData);
    } catch (error) {
        console.error('情感图表创建失败:', error);
    }
}

// 加载仪表盘数据（改进版）
function loadDashboardData() {
    try {
        console.log('加载仪表盘数据...');

        // 更新统计卡片
        updateStatCards();

        // 加载情感状态
        updateCurrentEmotion('happy', 85, '表现出积极乐观的特质，社交倾向较强');

        // 主动请求情感统计数据
        setTimeout(() => {
            socket.emit('get_emotion_statistics');
        }, 1000);

        // 加载欢迎消息
        loadWelcomeMessages();

        console.log('仪表盘数据加载完成');
    } catch (error) {
        console.error('仪表盘数据加载失败:', error);
    }
}

// 加载欢迎消息
function loadWelcomeMessages() {
    const welcomeMessages = [
        '您的数字人格助手已就绪',
        '开始探索您的人格特征吧',
        '今天想了解自己的哪个方面？'
    ];

    const randomMessage = welcomeMessages[Math.floor(Math.random() * welcomeMessages.length)];
    console.log('欢迎消息:', randomMessage);
}

// 更新统计卡片
function updateStatCards() {
    updateStatCard('emotionCount', emotionCount);
    updateStatCard('chatCount', chatCount);
    updateStatCard('personalityScore', '92%');
}

// 更新单个统计卡片
function updateStatCard(elementId, value) {
    const element = document.getElementById(elementId);
    if (!element) return;

    try {
        if (typeof value === 'string') {
            element.textContent = value;
        } else {
            // 数字动画效果
            const finalValue = parseInt(value);
            let current = 0;
            const increment = Math.max(1, finalValue / 30);

            const timer = setInterval(() => {
                current += increment;
                if (current >= finalValue) {
                    current = finalValue;
                    clearInterval(timer);
                }
                element.textContent = Math.floor(current);
            }, 50);
        }
    } catch (error) {
        console.error(`更新统计卡片 ${elementId} 失败:`, error);
        element.textContent = value;
    }
}

// 更新当前情感
function updateCurrentEmotion(emotion, confidence, insight) {
    const emotionElement = document.getElementById('currentEmotion');
    const confidenceElement = document.getElementById('emotionConfidence');
    const insightElement = document.getElementById('emotionInsight');

    if (emotionElement) {
        const emotionConfig = getEmotionConfig(emotion);

        emotionElement.innerHTML = `
            <i class="${emotionConfig.icon}"></i>
            <span>${emotionConfig.name}</span>
        `;

        emotionElement.style.background = `linear-gradient(135deg, ${emotionConfig.color}, ${emotionConfig.color}88)`;
    }

    if (confidenceElement) {
        confidenceElement.textContent = `${confidence}%`;
    }

    if (insightElement) {
        insightElement.textContent = insight;
    }
}

// 获取情感配置
function getEmotionConfig(emotion) {
    const configs = {
        'happy': { icon: 'fas fa-smile', name: '快乐', color: '#43e97b' },
        'sad': { icon: 'fas fa-frown', name: '悲伤', color: '#4facfe' },
        'angry': { icon: 'fas fa-angry', name: '愤怒', color: '#f5576c' },
        'surprise': { icon: 'fas fa-surprise', name: '惊讶', color: '#f093fb' },
        'fear': { icon: 'fas fa-grimace', name: '恐惧', color: '#764ba2' },
        'disgust': { icon: 'fas fa-meh-blank', name: '厌恶', color: '#6c757d' },
        'neutral': { icon: 'fas fa-meh', name: '平静', color: '#667eea' }
    };

    return configs[emotion] || configs['neutral'];
}

// Socket事件处理
socket.on('connect', function() {
    console.log('Dashboard Socket.IO 连接成功');
    const chatStatus = document.getElementById('chatStatus');
    if (chatStatus) {
        chatStatus.textContent = '在线 - 已学习您的人格特征';
    }
});

socket.on('disconnect', function() {
    console.log('Dashboard Socket.IO 连接断开');
    const chatStatus = document.getElementById('chatStatus');
    if (chatStatus) {
        chatStatus.textContent = '离线 - 正在重新连接...';
    }
});

socket.on('personality_update', function(data) {
    console.log('收到人格分析数据:', data);
    updateRealTimeAnalysis(data);
});

socket.on('persona_response', function(data) {
    console.log('收到AI回复:', data);
    removeTypingIndicator();
    addChatMessage('ai', data.message, data.timestamp);

    // 恢复发送按钮
    if (sendMessageBtn) {
        sendMessageBtn.disabled = false;
        sendMessageBtn.innerHTML = '<i class="fas fa-paper-plane"></i>';
    }

    if (data.personality_insight) {
        addAIInsight(data.personality_insight);
    }
});

socket.on('personality_dna', function(data) {
    console.log('收到人格DNA数据:', data);
    renderPersonalityDNA(data);

    // 恢复刷新按钮
    if (refreshProfileBtn) {
        refreshProfileBtn.innerHTML = '<i class="fas fa-refresh"></i> 刷新档案';
        refreshProfileBtn.disabled = false;
    }
});

// 新增：情感统计数据监听器
socket.on('emotion_statistics', function(data) {
    console.log('收到情感统计数据:', data);

    try {
        const emotionCtx = document.getElementById('emotionChart');
        if (emotionCtx && data.percentages) {
            createEmotionChart(emotionCtx, data.percentages);
        }

        // 更新情感分析次数
        if (data.total_sessions) {
            updateStatCard('emotionCount', data.total_sessions);
        }
    } catch (error) {
        console.error('处理情感统计数据失败:', error);
    }
});

socket.on('chat_error', function(data) {
    console.error('聊天错误:', data);
    removeTypingIndicator();
    showNotification('error', '聊天功能暂时不可用: ' + data.error);

    // 恢复发送按钮
    if (sendMessageBtn) {
        sendMessageBtn.disabled = false;
        sendMessageBtn.innerHTML = '<i class="fas fa-paper-plane"></i>';
    }
});

socket.on('analysis_error', function(data) {
    console.error('分析错误:', data);
    showNotification('error', '分析功能出错: ' + data.error);
    stopRealTimeAnalysis();
});

// 显示通知
function showNotification(type, message) {
    const notification = document.createElement('div');
    notification.className = `notification ${type}`;
    notification.innerHTML = `
        <i class="fas fa-${type === 'success' ? 'check' : type === 'error' ? 'exclamation' : 'info'}-circle"></i>
        <span>${message}</span>
        <button class="notification-close">&times;</button>
    `;

    document.body.appendChild(notification);

    // 自动关闭
    setTimeout(() => {
        notification.classList.add('fade-out');
        setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 300);
    }, 5000);

    // 手动关闭
    notification.querySelector('.notification-close').addEventListener('click', () => {
        notification.classList.add('fade-out');
        setTimeout(() => {
            if (notification.parentNode) {
                notification.parentNode.removeChild(notification);
            }
        }, 300);
    });
}

// 初始化动画（增强版）
function initializeAnimations() {
    const style = document.createElement('style');
    style.textContent = `
        @keyframes slideInDNA {
            to {
                opacity: 1;
                transform: translateX(0);
            }
        }

        .typing-dots {
            display: flex;
            gap: 4px;
            padding: 8px 0;
        }

        .typing-dots span {
            width: 6px;
            height: 6px;
            background: #667eea;
            border-radius: 50%;
            animation: typingBounce 1.5s infinite;
        }

        .typing-dots span:nth-child(2) {
            animation-delay: 0.2s;
        }

        .typing-dots span:nth-child(3) {
            animation-delay: 0.4s;
        }

        @keyframes typingBounce {
            0%, 80%, 100% { transform: scale(0.8); opacity: 0.5; }
            40% { transform: scale(1); opacity: 1; }
        }

        .notification {
            position: fixed;
            top: 20px;
            right: 20px;
            padding: 15px 20px;
            border-radius: 8px;
            color: white;
            font-weight: 500;
            z-index: 10000;
            transform: translateX(400px);
            animation: slideInNotification 0.3s ease-out forwards;
        }

        .notification.success { background: #28a745; }
        .notification.error { background: #dc3545; }
        .notification.info { background: #17a2b8; }

        .notification.fade-out {
            animation: slideOutNotification 0.3s ease-out forwards;
        }

        @keyframes slideInNotification {
            to { transform: translateX(0); }
        }

        @keyframes slideOutNotification {
            to { transform: translateX(400px); }
        }

        .dna-bars {
            display: flex;
            flex-direction: column;
            gap: 15px;
        }

        .dna-bar-item {
            display: flex;
            align-items: center;
            gap: 10px;
        }

        .gene-label {
            width: 80px;
            font-size: 12px;
            color: #666;
        }

        .gene-bar {
            flex: 1;
            height: 20px;
            background: #f0f0f0;
            border-radius: 10px;
            overflow: hidden;
        }

        .gene-fill {
            height: 100%;
            background: linear-gradient(90deg, #667eea, #764ba2);
            border-radius: 10px;
            transition: width 0.5s ease;
        }

        .gene-value {
            width: 40px;
            text-align: right;
            font-size: 12px;
            font-weight: bold;
            color: #333;
        }

        /* ✅ 新增：人格特征条动画样式 */
        .trait-fill {
            transition: width 0.8s cubic-bezier(0.4, 0, 0.2, 1);
            background: linear-gradient(90deg, #667eea, #764ba2);
        }

        .trait-bar {
            overflow: hidden;
            border-radius: 10px;
            position: relative;
        }

        .trait-bar::after {
            content: '';
            position: absolute;
            top: 0;
            left: -100%;
            width: 100%;
            height: 100%;
            background: linear-gradient(90deg, transparent, rgba(255,255,255,0.3), transparent);
            animation: shimmer 2s infinite;
        }

        @keyframes shimmer {
            0% { left: -100%; }
            100% { left: 100%; }
        }
    `;
    document.head.appendChild(style);
}

// 页面卸载时清理资源
window.addEventListener('beforeunload', function() {
    console.log('清理Dashboard资源');
    if (analysisStream) {
        analysisStream.getTracks().forEach(track => track.stop());
    }
    if (isAnalyzing) {
        stopRealTimeAnalysis();
    }
    if (socket) {
        socket.disconnect();
    }
});

// 页面可见性变化处理
document.addEventListener('visibilitychange', function() {
    if (document.hidden && isAnalyzing) {
        stopRealTimeAnalysis();
        showNotification('info', '页面隐藏，已暂停实时分析');
    }
});

console.log('PersonaGPT Dashboard JavaScript 加载完成');






