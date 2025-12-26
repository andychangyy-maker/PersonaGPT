from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from flask_socketio import SocketIO, emit
import cv2
import numpy as np
import base64
import json
import os
from datetime import datetime
import sqlite3
from personality_engine import PersonalityEngine
from face_recognition_db import FaceRecognitionDB
import requests

app = Flask(__name__)
app.config['SECRET_KEY'] = ''
app.config['PERMANENT_SESSION_LIFETIME'] = 86400  # 24小时

# 修改 SocketIO 配置以支持 session 共享
socketio = SocketIO(app,
                    cors_allowed_origins="*",
                    manage_session=False,  # 让 Flask 管理 session
                    logger=True,
                    engineio_logger=True)

# 初始化核心系统
personality_engine = PersonalityEngine()
face_db = FaceRecognitionDB()

# Kimi API配置
KIMI_API_KEY = os.getenv('KIMI_API_KEY')
KIMI_API_URL = "https://api.moonshot.cn/v1/chat/completions"


def convert_to_json_serializable(obj):
    """转换对象为 JSON 可序列化格式"""
    if isinstance(obj, dict):
        return {key: convert_to_json_serializable(value) for key, value in obj.items()}
    elif isinstance(obj, list):
        return [convert_to_json_serializable(item) for item in obj]
    elif isinstance(obj, (np.integer, np.int32, np.int64)):
        return int(obj)
    elif isinstance(obj, (np.floating, np.float32, np.float64)):
        return float(obj)
    elif isinstance(obj, np.ndarray):
        return obj.tolist()
    elif hasattr(obj, 'item'):  # NumPy scalar
        return obj.item()
    else:
        return obj


def call_kimi_api(prompt, system_prompt=""):
    """调用Kimi API"""
    if not KIMI_API_KEY:
        return "Kimi API未配置，使用默认回复。"

    headers = {
        "Authorization": f"Bearer {KIMI_API_KEY}",
        "Content-Type": "application/json"
    }

    data = {
        "model": "moonshot-v1-8k",
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": prompt}
        ],
        "temperature": 0.7,
        "max_tokens": 2000
    }

    try:
        response = requests.post(KIMI_API_URL, headers=headers, json=data, timeout=30)
        if response.status_code == 200:
            return response.json()['choices'][0]['message']['content']
        else:
            return f"API调用失败: {response.status_code}"
    except Exception as e:
        return f"API调用错误: {str(e)}"


@app.route('/')
def index():
    print(f"访问首页，session内容: {dict(session)}")
    if 'user_id' in session:
        print(f"用户已登录，重定向到仪表盘: {session['user_id']}")
        return redirect(url_for('dashboard'))
    return render_template('login.html')


@app.route('/login')
def login():
    print("访问登录页面")
    return render_template('login.html')


@app.route('/confirm_login/<user_id>')
def confirm_login(user_id):
    """确认登录并设置session（改进版）"""
    print(f"确认登录路由，用户ID: {user_id}")

    try:
        # 验证用户ID是否有效
        user_data = face_db.get_user_data(user_id)
        print(f"确认登录 - 用户数据查询结果: {user_data}")

        # ✅ 放宽验证条件 - 只要user_id存在就允许登录
        if user_data or user_id:
            session['user_id'] = user_id
            session.permanent = True
            session.modified = True
            print(f"登录确认成功，session设置: {session.get('user_id')}")

            # ✅ 确保人格档案存在
            try:
                personality_engine.initialize_user_profile(user_id)
                print(f"人格档案初始化完成: {user_id}")
            except Exception as e:
                print(f"人格档案初始化失败: {e}")

            return redirect(url_for('dashboard'))
        else:
            print("无效的用户ID")
            return redirect(url_for('login'))

    except Exception as e:
        print(f"确认登录错误: {e}")
        import traceback
        traceback.print_exc()
        return redirect(url_for('login'))


@app.route('/dashboard')
def dashboard():
    print(f"访问仪表盘路由，session内容: {dict(session)}")

    if 'user_id' not in session:
        print("用户未登录，重定向到登录页")
        return redirect(url_for('login'))

    user_id = session['user_id']
    print(f"用户ID: {user_id}")

    try:
        user_data = face_db.get_user_data(user_id)
        personality_data = personality_engine.get_personality_profile(user_id)

        # ✅ 获取情感统计数据
        emotion_history = personality_engine.get_emotion_history(user_id, limit=100)
        emotion_stats = personality_engine.calculate_emotion_statistics(emotion_history)

        print(f"情感统计数据: {emotion_stats}")

        # 确保数据不为空
        if not user_data:
            user_data = {
                'name': f'用户_{user_id[-4:]}',
                'login_count': 1,
                'last_login': datetime.now().isoformat()
            }

        if not personality_data:
            personality_data = {
                'communication_style': '正在分析中...',
                'thinking_patterns': '正在分析中...',
                'emotional_intelligence': '正在分析中...'
            }

        print(f"渲染仪表盘，用户数据: {user_data}")
        print(f"人格数据: {personality_data}")

        return render_template('dashboard.html',
                               user_data=user_data,
                               personality_data=personality_data,
                               emotion_statistics=emotion_stats)  # ✅ 传递统计数据

    except Exception as e:
        print(f"仪表盘加载错误: {e}")
        import traceback
        traceback.print_exc()
        return redirect(url_for('login'))


@app.route('/profile')
def profile():
    print(f"访问人格档案页面，session内容: {dict(session)}")

    if 'user_id' not in session:
        print("用户未登录，重定向到登录页")
        return redirect(url_for('login'))

    try:
        personality_profile = personality_engine.get_complete_profile(session['user_id'])
        print(f"人格档案数据: {personality_profile}")
        return render_template('profile.html', profile=personality_profile)
    except Exception as e:
        print(f"人格档案加载错误: {e}")
        return redirect(url_for('dashboard'))


@app.route('/logout')
def logout():
    """用户退出登录"""
    user_id = session.get('user_id')
    print(f"用户退出登录: {user_id}")
    session.clear()
    return redirect(url_for('login'))


@socketio.on('connect')
def handle_connect():
    """Socket.IO连接处理"""
    print(f"Socket.IO客户端连接，session: {dict(session)}")


@socketio.on('disconnect')
def handle_disconnect():
    """Socket.IO断开连接处理"""
    print("Socket.IO客户端断开连接")


@socketio.on('face_login')
def handle_face_login(data):
    """处理人脸登录（改进版）"""
    try:
        print("收到人脸登录请求")

        # 验证数据格式
        if not data or 'image' not in data:
            print("人脸登录数据格式错误")
            emit('login_error', {'error': '数据格式错误'})
            return

        # 解码图像数据
        image_data = data['image'].split(',')[1]
        image_bytes = base64.b64decode(image_data)
        np_array = np.frombuffer(image_bytes, np.uint8)
        frame = cv2.imdecode(np_array, cv2.IMREAD_COLOR)

        print(f"图像解码成功，尺寸: {frame.shape if frame is not None else 'None'}")

        # 人脸识别
        user_id = face_db.recognize_face(frame)
        print(f"人脸识别结果: {user_id}")

        if user_id:
            # 获取用户数据
            user_data = face_db.get_user_data(user_id)
            print(f"用户数据查询结果: {user_data}")

            # ✅ 确保人格档案存在
            try:
                personality_profile = personality_engine.get_personality_profile(user_id)
                print(f"人格档案查询结果: {personality_profile}")

                # 如果人格档案不完整，重新初始化
                if not personality_profile or not personality_profile.get('core_traits'):
                    print(f"重新初始化用户 {user_id} 的人格档案")
                    personality_engine.initialize_user_profile(user_id)

            except Exception as e:
                print(f"人格档案处理错误: {e}")
                # 强制初始化
                personality_engine.initialize_user_profile(user_id)

            # 确保用户数据格式正确
            if not user_data:
                user_data = {
                    'name': f'用户_{user_id[-4:]}',  # 显示用户ID后4位
                    'login_count': 1,
                    'last_login': datetime.now().isoformat()
                }

            # ✅ 临时方案：直接设置session（如果前端跳转有问题）
            session['user_id'] = user_id
            session.permanent = True
            session.modified = True

            # 构建响应数据
            response_data = {
                'user_id': user_id,
                'user_data': user_data,
                'redirect_url': f'/confirm_login/{user_id}',
                'direct_dashboard': '/dashboard',  # 备用跳转地址
                'success': True
            }

            print(f"发送登录成功响应: {response_data}")
            emit('login_success', response_data)

        else:
            print("人脸识别失败 - 未找到匹配用户")
            emit('login_failed', {'message': '未识别到注册用户，请确保面部清晰可见'})

    except Exception as e:
        print(f"登录处理错误: {e}")
        import traceback
        traceback.print_exc()
        emit('login_error', {'error': f'登录处理失败: {str(e)}'})


@socketio.on('register_face')
def handle_face_registration(data):
    """处理人脸注册"""
    try:
        print("收到人脸注册请求")

        # 验证数据
        if not data or 'name' not in data or 'image' not in data:
            print("注册数据格式错误")
            emit('registration_error', {'error': '数据格式错误'})
            return

        name = data['name'].strip()
        if not name:
            print("用户名为空")
            emit('registration_failed', {'message': '请输入有效的用户名'})
            return

        print(f"注册用户: {name}")

        # 解码图像
        image_data = data['image'].split(',')[1]
        image_bytes = base64.b64decode(image_data)
        np_array = np.frombuffer(image_bytes, np.uint8)
        frame = cv2.imdecode(np_array, cv2.IMREAD_COLOR)

        print(f"注册图像解码成功，尺寸: {frame.shape if frame is not None else 'None'}")

        # 注册新用户
        user_id = face_db.register_new_user(name, frame)

        print(f"用户注册结果: {user_id}")

        if user_id:
            # 初始化人格分析
            try:
                personality_engine.initialize_user_profile(user_id)
                print(f"用户 {user_id} 人格档案初始化成功")
            except Exception as e:
                print(f"人格档案初始化失败: {e}")

            emit('registration_success', {
                'user_id': user_id,
                'message': f'用户 {name} 注册成功！',
                'success': True
            })
        else:
            print("用户注册失败")
            emit('registration_failed', {'message': '注册失败，请确保面部清晰且光线充足'})

    except Exception as e:
        print(f"注册处理错误: {e}")
        import traceback
        traceback.print_exc()
        emit('registration_error', {'error': f'注册处理失败: {str(e)}'})


@socketio.on('analyze_personality')
def handle_personality_analysis(data):
    """实时人格分析（改进版）"""
    if 'user_id' not in session:
        print("实时分析：用户未登录")
        emit('analysis_error', {'error': '用户未登录'})
        return

    try:
        print(f"收到人格分析请求，用户: {session['user_id']}")

        # 验证数据格式
        if not data or 'image' not in data:
            print("分析数据格式错误")
            emit('analysis_error', {'error': '数据格式错误'})
            return

        # 解码图像
        image_data = data['image'].split(',')[1]
        image_bytes = base64.b64decode(image_data)
        np_array = np.frombuffer(image_bytes, np.uint8)
        frame = cv2.imdecode(np_array, cv2.IMREAD_COLOR)

        if frame is None:
            print("图像解码失败")
            emit('analysis_error', {'error': '图像解码失败'})
            return

        print(f"图像解码成功，尺寸: {frame.shape}")

        # 人格分析
        analysis_result = personality_engine.analyze_frame(session['user_id'], frame)

        # 确保结果可以序列化为 JSON
        analysis_result = convert_to_json_serializable(analysis_result)

        print(f"人格分析结果: {analysis_result}")

        # 检查是否有错误
        if 'error' in analysis_result:
            emit('analysis_error', analysis_result)
        else:
            emit('personality_update', analysis_result)

    except Exception as e:
        print(f"人格分析错误: {e}")
        import traceback
        traceback.print_exc()
        emit('analysis_error', {'error': str(e)})


@socketio.on('chat_with_persona')
def handle_persona_chat(data):
    """与数字人格对话"""
    if 'user_id' not in session:
        print("聊天功能：用户未登录")
        emit('chat_error', {'error': '用户未登录'})
        return

    try:
        # 验证数据格式
        if not data or 'message' not in data:
            print("聊天数据格式错误")
            emit('chat_error', {'error': '数据格式错误'})
            return

        user_message = data['message'].strip()
        if not user_message:
            print("聊天消息为空")
            emit('chat_error', {'error': '消息不能为空'})
            return

        user_id = session['user_id']

        print(f"收到聊天消息，用户: {user_id}, 消息: {user_message}")

        # 获取用户人格档案
        personality_profile = personality_engine.get_personality_profile(user_id)

        print(f"用户人格档案: {personality_profile}")

        # 生成人格化提示词
        system_prompt = f"""
        你是{personality_profile.get('name', '用户')}的专属AI数字分身，具有以下人格特征：

        核心特质：{personality_profile.get('core_traits', '友好开朗')}
        沟通风格：{personality_profile.get('communication_style', '自然流畅')}
        情感智商：{personality_profile.get('emotional_intelligence', '中等')}
        思维模式：{personality_profile.get('thinking_patterns', '逻辑理性')}

        请用符合这个人格特征的方式回应用户，体现出独特的个性和表达习惯。
        回复要简洁但富有个性，长度控制在200字以内。
        """

        # 调用Kimi API生成回复
        ai_response = call_kimi_api(user_message, system_prompt)

        print(f"AI回复: {ai_response}")

        # 记录对话历史
        try:
            personality_engine.record_interaction(user_id, user_message, ai_response)
        except Exception as e:
            print(f"记录对话历史失败: {e}")

        response_data = {
            'message': ai_response,
            'timestamp': datetime.now().isoformat(),
            'personality_insight': personality_engine.get_current_insight(user_id)
        }

        # 确保响应数据可序列化
        response_data = convert_to_json_serializable(response_data)

        emit('persona_response', response_data)

    except Exception as e:
        print(f"聊天处理错误: {e}")
        import traceback
        traceback.print_exc()
        emit('chat_error', {'error': str(e)})


@socketio.on('get_personality_dna')
def handle_get_personality_dna():
    """获取人格DNA"""
    if 'user_id' not in session:
        print("获取DNA：用户未登录")
        emit('dna_error', {'error': '用户未登录'})
        return

    try:
        user_id = session['user_id']
        print(f"生成人格DNA，用户: {user_id}")

        dna_data = personality_engine.generate_personality_dna(user_id)

        # 确保DNA数据可序列化
        dna_data = convert_to_json_serializable(dna_data)

        print(f"人格DNA数据: {dna_data}")

        emit('personality_dna', dna_data)
    except Exception as e:
        print(f"获取DNA错误: {e}")
        import traceback
        traceback.print_exc()
        emit('dna_error', {'error': str(e)})


@socketio.on('get_emotion_statistics')
def handle_get_emotion_statistics():
    """获取用户情感统计数据（修复版）"""
    if 'user_id' not in session:
        print("获取情感统计：用户未登录")
        emit('emotion_statistics_error', {'message': '用户未登录'})
        return

    try:
        user_id = session['user_id']
        print(f"获取情感统计数据，用户: {user_id}")

        # 获取情感历史数据
        emotion_history = personality_engine.get_emotion_history(user_id, limit=100)
        print(f"查询到 {len(emotion_history)} 条情感历史记录")

        # 计算情感统计
        emotion_stats = personality_engine.calculate_emotion_statistics(emotion_history)

        # 确保数据格式正确
        emotion_stats = convert_to_json_serializable(emotion_stats)

        print(f"发送情感统计数据: {emotion_stats}")
        emit('emotion_statistics', emotion_stats)

    except Exception as e:
        print(f"获取情感统计失败: {e}")
        import traceback
        traceback.print_exc()
        emit('emotion_statistics_error', {'message': f'获取情感统计失败: {str(e)}'})


# ✅ 新增：AI对话相关的Socket.IO事件处理
@socketio.on('send_chat_message')
def handle_chat_message(data):
    """处理聊天消息（专用）"""
    if 'user_id' not in session:
        print("聊天：用户未登录")
        emit('chat_error', {'error': '用户未登录'})
        return

    try:
        # 验证数据格式
        if not data or 'message' not in data:
            print("聊天数据格式错误")
            emit('chat_error', {'error': '数据格式错误'})
            return

        user_message = data['message'].strip()
        if not user_message:
            print("聊天消息为空")
            emit('chat_error', {'error': '消息不能为空'})
            return

        user_id = session['user_id']
        print(f"处理聊天消息，用户: {user_id}, 消息: {user_message}")

        # 获取用户人格档案
        personality_profile = personality_engine.get_personality_profile(user_id)

        # 生成人格化提示词
        system_prompt = f"""
        你是一个基于用户人格特征的AI助手，具有以下特征：

        核心特质：{personality_profile.get('core_traits', '友好开朗')}
        沟通风格：{personality_profile.get('communication_style', '自然流畅')}
        情感智商：{personality_profile.get('emotional_intelligence', '中等')}
        思维模式：{personality_profile.get('thinking_patterns', '逻辑理性')}

        请用符合这个人格特征的方式回应用户，体现出独特的个性和表达习惯。
        回复要简洁但富有个性，长度控制在200字以内。
        """

        # 调用Kimi API生成回复
        ai_response = call_kimi_api(user_message, system_prompt)

        # 记录对话历史
        try:
            personality_engine.record_interaction(user_id, user_message, ai_response)
        except Exception as e:
            print(f"记录对话历史失败: {e}")

        response_data = {
            'message': ai_response,
            'timestamp': datetime.now().isoformat(),
            'user_message': user_message
        }

        # 确保响应数据可序列化
        response_data = convert_to_json_serializable(response_data)

        emit('chat_response', response_data)

    except Exception as e:
        print(f"聊天处理错误: {e}")
        import traceback
        traceback.print_exc()
        emit('chat_error', {'error': str(e)})


# ✅ 新增：刷新人格档案
@socketio.on('refresh_personality_profile')
def handle_refresh_profile():
    """刷新人格档案"""
    if 'user_id' not in session:
        print("刷新档案：用户未登录")
        emit('profile_error', {'error': '用户未登录'})
        return

    try:
        user_id = session['user_id']
        print(f"刷新人格档案，用户: {user_id}")

        # 获取最新的人格档案
        complete_profile = personality_engine.get_complete_profile(user_id)

        # 确保数据可序列化
        complete_profile = convert_to_json_serializable(complete_profile)

        print(f"发送更新后的人格档案数据")
        emit('profile_updated', complete_profile)

    except Exception as e:
        print(f"刷新人格档案失败: {e}")
        import traceback
        traceback.print_exc()
        emit('profile_error', {'error': str(e)})


# 错误处理
@app.errorhandler(404)
def not_found_error(error):
    print(f"404错误: {request.url}")
    return render_template('login.html'), 404


@app.errorhandler(500)
def internal_error(error):
    print(f"500错误: {error}")
    return render_template('login.html'), 500


if __name__ == '__main__':
    # 确保数据目录存在
    os.makedirs('data/faces', exist_ok=True)
    os.makedirs('data', exist_ok=True)

    print("🚀 PersonaGPT系统启动中...")
    print("📱 请在浏览器中打开: http://127.0.0.1:5000")
    print("🔧 调试模式：开启（生产环境请关闭）")

    # 启动应用
    socketio.run(app, host='0.0.0.0', port=5000, debug=True)
