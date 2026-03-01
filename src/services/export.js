// src/services/export.js
import { api } from '../api/client.js';

export class ExportService {
    constructor() {
        this.diaries = [];
        this.images = []; // 存储图片元数据
        this.userId = null;
        this.userEmail = null;
    }

    /**
     * 执行全量拉取流程
     * @param {Function} onProgress - 进度回调函数 (msg, percentage)
     */
    async fetchAll(onProgress) {
        this.diaries = [];
        this.images = [];
        let currentTs = 0;
        let isFinished = false;

        onProgress(chrome.i18n.getMessage("progressStartFetch"), 10);

        // 1. 增量拉取日记列表
        while (!isFinished) {
            const syncData = await api.syncDiaries(currentTs);
            if (syncData.error !== 0) throw new Error(chrome.i18n.getMessage("errorSyncApi"));

            if (currentTs === 0 && syncData.user_config) {
                this.userId = syncData.user_config.userid;
                this.userEmail = syncData.user_config.useremail;
            }

            // 收集日记
            const batchDiaries = syncData.diaries || [];
            
            // 收集图片元数据 (sync 接口也会返回 images 字段)
            const batchImages = syncData.images || [];
            
            if (batchDiaries.length === 0 && batchImages.length === 0) {
                 isFinished = true;
                 break;
            }

            let maxTs = currentTs;

            if (batchDiaries.length > 0) {
                batchDiaries.forEach(d => {
                    if (!this.diaries.find(exist => exist.id === d.id)) {
                        this.diaries.push(d);
                    }
                    if (d.ts > maxTs) maxTs = d.ts;
                });
            }
            
            batchImages.forEach(img => {
                if (!this.images.find(exist => exist.image_id === img.image_id)) {
                    this.images.push(img);
                }
            });

            // 简单的防死循环：如果 maxTs 没有变大，说明可能到头了
            if (maxTs <= currentTs) {
                isFinished = true;
            } else {
                currentTs = maxTs;
            }
            
            // 重要：修正图片拉取逻辑
            // sync 接口可能一次性返回的图片不多，或者 maxTs 主要是基于日记的
            // 我们需要确保所有图片元数据都被收集
            // 如果某次 sync 只返回了 images 而没有 diaries，maxTs 可能不会更新 (取决于 images 是否有 ts)
            // 观察数据：images 里的 item 有 "lt" 字段，这可能是图片的 timestamp
            if (batchImages.length > 0) {
                 batchImages.forEach(img => {
                     if (img.lt > maxTs) maxTs = img.lt;
                 });
                 if (maxTs > currentTs) currentTs = maxTs;
            }

            onProgress(chrome.i18n.getMessage("progressFetchedIndexes", [this.diaries.length, this.images.length]), 30);
        }

        if (this.diaries.length === 0) {
            onProgress(chrome.i18n.getMessage("progressEmptyDiary"), 100);
            // 即使是空的也返回结构
            return { diaries: [], images: [], userId: this.userId, userEmail: this.userEmail };
        }

        // 2. 拉取缺失的正文 (如果有 is_simple 标记，则拉取全量)
        this.diaries.sort((a, b) => a.createdtime - b.createdtime);
        
        for (let i = 0; i < this.diaries.length; i++) {
            const progressPct = 30 + Math.floor((i / this.diaries.length) * 60);
            if (i % 5 === 0) onProgress(chrome.i18n.getMessage("progressFetchingContent", [i + 1, this.diaries.length]), progressPct);

            const d = this.diaries[i];
            if (d.is_simple || !d.content) {
                try {
                    const detailData = await api.getDiaryById(this.userId, d.id);
                    if (detailData.diaries && detailData.diaries.length > 0) {
                        this.diaries[i] = detailData.diaries[0];
                    }
                } catch (e) {
                    console.warn(chrome.i18n.getMessage("warnDetailFetchFailed", [d.id]), e);
                }
            }
        }

        onProgress(chrome.i18n.getMessage("progressFetchComplete"), 100);
        return { 
            diaries: this.diaries, 
            images: this.images,
            userId: this.userId, 
            userEmail: this.userEmail 
        };
    }
}
