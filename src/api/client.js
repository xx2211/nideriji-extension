// src/api/client.js
const BASE_URL = 'https://nideriji.cn/api';
let authToken = '';

export const setAuthToken = (token) => {
    authToken = token;
};

// 基础 POST 请求封装 (自动处理 FormData)
const post = async (endpoint, params = {}) => {
    const formData = new FormData();
    for (const [key, value] of Object.entries(params)) {
        formData.append(key, value);
    }

    const headers = {};
    if (authToken) {
        // 去除可能自带的 "token " 前缀，保持规范
        const cleanToken = authToken.replace(/^token\s+/i, '').trim();
        headers['auth'] = `token ${cleanToken}`;
    }

    const response = await fetch(`${BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: headers, // 注意：不要手动设置 Content-Type，fetch 使用 FormData 时会自动设置 boundary
        body: formData
    });

    if (!response.ok) throw new Error(`HTTP Error: ${response.status}`);
    return response.json();
};

// --- API 接口集 ---

export const api = {
    // 同步日记列表 (增量获取)
    syncDiaries: (diariesTs = 0) => post('/v2/sync/', {
        user_config_ts: 0,
        diaries_ts: diariesTs,
        readmark_ts: 0,
        images_ts: 0
    }),
    
    // 获取完整日记内容
    getDiaryById: (userId, diaryId) => post(`/diary/all_by_ids/${userId}/`, {
        diary_ids: diaryId
    }),

    // 获取单张图片 (返回 Blob)
    // 注意：图片下载可能需要特定的 auth header，且返回不是 JSON，所以不用 post 封装
    getImage: async (userId, imageId) => {
        // 图片服务器域名不同
        const IMG_BASE_URL = 'https://f.nideriji.cn/api'; 
        const headers = {};
        if (authToken) {
            const cleanToken = authToken.replace(/^token\s+/i, '').trim();
            headers['auth'] = `token ${cleanToken}`;
        }
        
        const response = await fetch(`${IMG_BASE_URL}/image/${userId}/${imageId}/`, {
            headers: headers
        });
        
        if (!response.ok) throw new Error(`Image Download Error: ${response.status}`);
        return response.blob();
    },

    // TODO: 预留删除接口
    deleteDiary: (diaryId) => post(`/diary/delete/${diaryId}/`, {})
};
