import cv2
import numpy as np
import sqlite3
import pickle
import os
from datetime import datetime
import face_recognition
import uuid


class FaceRecognitionDB:
    def __init__(self, db_path='data/users.db'):
        self.db_path = db_path
        self.faces_dir = 'data/faces'
        os.makedirs(os.path.dirname(db_path), exist_ok=True)
        os.makedirs(self.faces_dir, exist_ok=True)
        self.init_database()

        # 加载预训练的人脸检测模型
        self.face_cascade = cv2.CascadeClassifier(
            cv2.data.haarcascades + 'haarcascade_frontalface_default.xml'
        )

    def init_database(self):
        """初始化数据库"""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        cursor.execute('''
            CREATE TABLE IF NOT EXISTS users (
                user_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                face_encoding BLOB,
                created_at TIMESTAMP,
                last_login TIMESTAMP,
                login_count INTEGER DEFAULT 0
            )
        ''')

        conn.commit()
        conn.close()

    def detect_face(self, frame):
        """检测人脸"""
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = self.face_cascade.detectMultiScale(
            gray, scaleFactor=1.1, minNeighbors=5, minSize=(100, 100)
        )

        if len(faces) > 0:
            # 返回最大的人脸
            largest_face = max(faces, key=lambda f: f[2] * f[3])
            return largest_face
        return None

    def extract_face_encoding(self, frame):
        """提取人脸编码"""
        try:
            # 转换为RGB
            rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)

            # 检测人脸位置
            face_locations = face_recognition.face_locations(rgb_frame)

            if face_locations:
                # 提取人脸编码
                face_encodings = face_recognition.face_encodings(rgb_frame, face_locations)
                if face_encodings:
                    return face_encodings[0]
        except Exception as e:
            print(f"人脸编码提取失败: {e}")

        return None

    def register_new_user(self, name, face_image):
        """注册新用户"""
        try:
            # 提取人脸编码
            face_encoding = self.extract_face_encoding(face_image)

            if face_encoding is None:
                return None

            # 检查是否已存在相似人脸
            if self.find_similar_face(face_encoding):
                print("检测到相似人脸，用户可能已存在")
                return None

            # 生成用户ID
            user_id = str(uuid.uuid4())

            # 保存到数据库
            conn = sqlite3.connect(self.db_path)
            cursor = conn.cursor()

            cursor.execute('''
                INSERT INTO users (user_id, name, face_encoding, created_at, login_count)
                VALUES (?, ?, ?, ?, ?)
            ''', (user_id, name, pickle.dumps(face_encoding), datetime.now(), 0))

            conn.commit()
            conn.close()

            # 保存人脸图像
            face_image_path = os.path.join(self.faces_dir, f"{user_id}.jpg")
            cv2.imwrite(face_image_path, face_image)

            print(f"用户 {name} 注册成功，ID: {user_id}")
            return user_id

        except Exception as e:
            print(f"注册失败: {e}")
            return None

    def find_similar_face(self, face_encoding, threshold=0.6):
        """查找相似人脸"""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        cursor.execute('SELECT user_id, face_encoding FROM users')
        users = cursor.fetchall()
        conn.close()

        for user_id, stored_encoding_blob in users:
            stored_encoding = pickle.loads(stored_encoding_blob)

            # 计算人脸相似度
            distance = face_recognition.face_distance([stored_encoding], face_encoding)[0]

            if distance < threshold:
                return user_id

        return None

    def recognize_face(self, frame):
        """识别人脸"""
        try:
            face_encoding = self.extract_face_encoding(frame)

            if face_encoding is None:
                return None

            # 查找匹配的人脸
            user_id = self.find_similar_face(face_encoding, threshold=0.5)

            if user_id:
                # 更新登录信息
                self.update_login_info(user_id)
                return user_id

        except Exception as e:
            print(f"人脸识别失败: {e}")

        return None

    def update_login_info(self, user_id):
        """更新登录信息"""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        cursor.execute('''
            UPDATE users 
            SET last_login = ?, login_count = login_count + 1
            WHERE user_id = ?
        ''', (datetime.now(), user_id))

        conn.commit()
        conn.close()

    def get_user_data(self, user_id):
        """获取用户数据"""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        cursor.execute('''
            SELECT name, created_at, last_login, login_count
            FROM users WHERE user_id = ?
        ''', (user_id,))

        result = cursor.fetchone()
        conn.close()

        if result:
            return {
                'name': result[0],
                'created_at': result[1],
                'last_login': result[2],
                'login_count': result[3]
            }

        return None

    def get_all_users(self):
        """获取所有用户列表"""
        conn = sqlite3.connect(self.db_path)
        cursor = conn.cursor()

        cursor.execute('SELECT user_id, name, created_at, login_count FROM users')
        users = cursor.fetchall()
        conn.close()

        return users
