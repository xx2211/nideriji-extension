import { setAuthToken } from './src/api/client.js';
import { ExportService } from './src/services/export.js';
import { formatters, downloadBlob } from './src/utils/formatter.js';

const logEl = document.getElementById('log');
const btn = document.getElementById('startExportBtn');
const tokenInput = document.getElementById('tokenInput');
const formatSelect = document.getElementById('formatSelect');

// 简易日志工具
const log = (msg) => {
    const p = document.createElement('div');
    p.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
    logEl.appendChild(p);
    logEl.scrollTop = logEl.scrollHeight;
};

// ====== 新增：从网页 LocalStorage 直接抓取 Token 的逻辑 ======
async function autoFetchToken() {
    log(chrome.i18n.getMessage("logScanningTabs"));
    try {
        // 1. 查找所有打开的 nideriji.cn 标签页
        const tabs = await chrome.tabs.query({ url: "*://*.nideriji.cn/*" });
        
        if (tabs.length === 0) {
            log(chrome.i18n.getMessage("logNoTabsWarning"));
            return;
        }

        // 2. 向第一个找到的标签页注入极简代码，直接读取 localStorage
        // 注意：Manifest V3 中使用 scripting.executeScript 需要权限
        const injectionResults = await chrome.scripting.executeScript({
            target: { tabId: tabs[0].id },
            func: () => {
                // 这段代码会在真正的网页环境里执行！
                return window.localStorage.getItem('oh_diary_token');
            }
        });

        // 3. 解析返回结果
        // injectionResults 是一个数组，包含每个 frame 的结果，通常取第一个
        if (injectionResults && injectionResults[0] && injectionResults[0].result) {
            const tokenValue = injectionResults[0].result;
            tokenInput.value = tokenValue; // 自动填入输入框
            log(chrome.i18n.getMessage("logTokenFound"));
        } else {
            log(chrome.i18n.getMessage("logTokenNotFound"));
        }
    } catch (err) {
        log(chrome.i18n.getMessage("logTokenFetchFailed") + err.message);
        console.error(err);
    }
}

// 页面加载完成后自动执行
document.addEventListener('DOMContentLoaded', () => {
    // i18n initialization
    document.querySelectorAll('[data-i18n]').forEach(el => {
        el.textContent = chrome.i18n.getMessage(el.getAttribute('data-i18n'));
    });
    
    // Set placeholder for tokenInput using i18n
    const tokenInputEl = document.getElementById('tokenInput');
    if (tokenInputEl) {
        tokenInputEl.placeholder = chrome.i18n.getMessage("tokenPlaceholder");
    }
    
    autoFetchToken();
});
// =========================================================

btn.addEventListener('click', async () => {
    const token = tokenInput.value.trim();
    if (!token) return alert(chrome.i18n.getMessage("alertEnterToken"));

    setAuthToken(token);
    btn.disabled = true;
    logEl.innerHTML = ''; // 清空日志

    const exporter = new ExportService();
    const format = formatSelect.value;

    try {
        // 1. 获取数据 (传入回调更新 UI 日志)
        // fetchAll 返回的是 { diaries, images, userId, userEmail }
        const result = await exporter.fetchAll((msg, percent) => {
            log(`${msg} (${percent}%)`);
        });
        
        const { diaries, images, userId, userEmail } = result;

        // 2. 格式化数据
        log(chrome.i18n.getMessage("logFormatting", [formatSelect.options[formatSelect.selectedIndex].text]));
        const formatterFn = formatters[format];
        if (!formatterFn) throw new Error(chrome.i18n.getMessage("errUnknownStrategy"));
        
        // metadata 增强，传入 images 和 userId
        const metadata = { userEmail: userEmail || 'unknown', userId: userId, images: images };
        
        // 某些格式化过程（如下载图片打包 ZIP）是异步且耗时的，支持进度回调
        const { blob, ext } = await formatterFn(diaries, metadata, (msg, percent) => {
             log(chrome.i18n.getMessage("logPackaging", [msg, percent]));
        });

        // 3. 触发下载
        const filename = `nideriji_export_${new Date().getTime()}.${ext}`;
        downloadBlob(blob, filename);
        log(chrome.i18n.getMessage("logExportSuccess"));

    } catch (error) {
        log(chrome.i18n.getMessage("logError") + error.message);
        console.error(error);
    } finally {
        btn.disabled = false;
    }
});
