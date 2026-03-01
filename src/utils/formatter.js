// src/utils/formatter.js
import { api } from '../api/client.js';

export const formatters = {
    // 原始 JSON 格式
    json: async (diaries, metadata) => {
        const payload = {
            export_time: new Date().toISOString(),
            user_email: metadata.userEmail,
            total_count: diaries.length,
            diaries: diaries
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
        return { blob, ext: 'json' };
    },

    // 合并为一个 TXT 文件 (加分割线)
    txt_single: async (diaries) => {
        let content = "";
        diaries.forEach(d => {
            content += `${chrome.i18n.getMessage("textDate")}: ${d.createddate || chrome.i18n.getMessage("textUnknown")}\n`;
            content += `${chrome.i18n.getMessage("textTime")}: ${new Date(d.createdtime * 1000).toLocaleString()}\n`;
            if (d.weather) content += `${chrome.i18n.getMessage("textWeather")}: ${d.weather}\n`;
            content += `\n${d.content || ''}\n`;
            content += `\n----------------------------------------\n\n`;
        });
        const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
        return { blob, ext: 'txt' };
    },

    // 合并为一个 Markdown 文件
    md_single: async (diaries) => {
        let content = `# ${chrome.i18n.getMessage("mdTitle")}\n\n`;
        diaries.forEach(d => {
            content += `## ${d.createddate || chrome.i18n.getMessage("textUnknown")}\n`;
            content += `**${chrome.i18n.getMessage("textTime")}**: ${new Date(d.createdtime * 1000).toLocaleString()}  \n`;
            if (d.weather) content += `**${chrome.i18n.getMessage("textWeather")}**: ${d.weather}  \n`;
            content += `\n${d.content || ''}\n`;
            content += `\n---\n\n`;
        });
        const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
        return { blob, ext: 'md' };
    },
    
    // Markdown + 图片 (ZIP 压缩包)
    zip_md_img: async (diaries, metadata) => {
        if (!window.JSZip) throw new Error("JSZip 库未加载");
        const zip = new window.JSZip();
        const imgFolder = zip.folder("images");
        
        // 1. 构建图片映射表 (ImageID -> FileName)
        // 注意：API 返回的 images 列表通常是全局的或者包含了本次同步的所有图片
        // 我们需要建立一个查找表，方便后续替换
        const imageMap = new Map();
        
        if (metadata.images && metadata.images.length > 0) {
            // 下载图片并构建映射
            let count = 0;
            const total = metadata.images.length;
            
            for (const img of metadata.images) {
                // 简单的进度提示 (如果 UI 支持)
                // console.log(`下载图片: ${count}/${total}`);
                
                try {
                    // 调用 API 获取图片 Blob
                    // 注意：这里需要确保 api.getImage 已实现
                    // 假设 getImage 返回的是 Blob
                    const blob = await api.getImage(metadata.userId, img.image_id);
                    
                    // 确定扩展名
                    let ext = "jpg";
                    if (blob.type === "image/png") ext = "png";
                    else if (blob.type === "image/gif") ext = "gif";
                    else if (blob.type === "image/webp") ext = "webp";
                    
                    const fileName = `${img.image_id}.${ext}`;
                    
                    // 保存到 ZIP
                    imgFolder.file(fileName, blob);
                    
                    // 存入映射表，Key 为 image_id
                    imageMap.set(img.image_id, fileName);
                    
                } catch (e) {
                    console.warn(`图片 ${img.image_id} 下载失败`, e);
                }
                
                // 简单的限流，避免浏览器卡死
                await new Promise(r => setTimeout(r, 100));
            }
        }
        
        // 2. 生成 Markdown 内容并替换占位符
        let mdContent = `# ${chrome.i18n.getMessage("mdTitleWithImages")}\n\n`;
        
        // 辅助函数：替换内容中的 [图X]
        // 逻辑推测：
        // 这种 [图1], [图2] 通常对应 images 数组中的顺序，或者是 image_id？
        // 观察数据：content: "[图2]\n\n[图1]", images: [{image_id:1, ...}, {image_id:2, ...}]
        // 极大概率：[图X] 里的 X 对应的是 image_id
        const replaceImages = (content) => {
            if (!content) return "";
            return content.replace(/\[图(\d+)\]/g, (match, id) => {
                const imgId = parseInt(id, 10);
                const fileName = imageMap.get(imgId);
                if (fileName) {
                    return `\n![ID:${imgId}](images/${fileName})\n`;
                } else {
                    return `\n> [${chrome.i18n.getMessage("textImageLoadFailed", [imgId])}]\n`;
                }
            });
        };

        for (const d of diaries) {
            mdContent += `## ${d.createddate || chrome.i18n.getMessage("textUnknown")}\n`;
            mdContent += `**${chrome.i18n.getMessage("textTime")}**: ${new Date(d.createdtime * 1000).toLocaleString()}  \n`;
            if (d.weather) mdContent += `**${chrome.i18n.getMessage("textWeather")}**: ${d.weather}  \n`;
            
            // 替换正文中的图片占位符
            const processedContent = replaceImages(d.content || '');
            
            mdContent += `\n${processedContent}\n`;
            mdContent += `\n---\n\n`;
        }
        
        zip.file("diaries.md", mdContent);
        
        const zipBlob = await zip.generateAsync({ type: "blob" });
        return { blob: zipBlob, ext: 'zip' };
    },

    // PDF 导出 (直接打印到单个 PDF)
    pdf: async (diaries, metadata) => {
        if (!window.html2pdf) throw new Error("html2pdf 库未加载");

        // 1. 构建 HTML 结构
        const container = document.createElement("div");
        container.style.fontFamily = "sans-serif, 'Microsoft YaHei'";
        container.style.padding = "20px";
        container.style.lineHeight = "1.6";
        container.style.color = "#333";

        const title = document.createElement("h1");
        title.innerText = chrome.i18n.getMessage("mdTitle");
        title.style.textAlign = "center";
        container.appendChild(title);

        // 获取并缓存图片 Blob URL，避免渲染时跨域和防盗链
        const imageUrlMap = new Map();
        if (metadata.images && metadata.images.length > 0) {
            for (const img of metadata.images) {
                try {
                    const blob = await api.getImage(metadata.userId, img.image_id);
                    const url = URL.createObjectURL(blob);
                    imageUrlMap.set(img.image_id, url);
                } catch (e) {
                    console.warn(`图片 ${img.image_id} 加载失败用于 PDF 渲染`, e);
                }
            }
        }

        // 解析并渲染每篇日记
        for (const d of diaries) {
            const entry = document.createElement("div");
            entry.style.marginBottom = "40px";
            entry.style.pageBreakInside = "avoid"; // 尽量避免将日记截断

            // 标题 / 日期
            const header = document.createElement("h3");
            header.innerText = d.createddate || chrome.i18n.getMessage("textUnknown");
            header.style.borderBottom = "1px solid #eee";
            header.style.paddingBottom = "8px";
            entry.appendChild(header);

            // 元信息
            const meta = document.createElement("p");
            meta.style.fontSize = "12px";
            meta.style.color = "#888";
            let metaText = `${chrome.i18n.getMessage("textTime")}: ${new Date(d.createdtime * 1000).toLocaleString()}`;
            if (d.weather) metaText += ` | ${chrome.i18n.getMessage("textWeather")}: ${d.weather}`;
            meta.innerText = metaText;
            entry.appendChild(meta);

            // 正文，处理图片占位符 [图X]
            const contentDiv = document.createElement("div");
            let rawContent = d.content || '';
            
            // 分割文本和图片
            const parts = rawContent.split(/(\[图\d+\])/g);
            parts.forEach(part => {
                const match = part.match(/\[图(\d+)\]/);
                if (match) {
                    const imgId = parseInt(match[1], 10);
                    const imgUrl = imageUrlMap.get(imgId);
                    if (imgUrl) {
                        const imgEl = document.createElement("img");
                        imgEl.src = imgUrl;
                        imgEl.style.maxWidth = "100%";
                        imgEl.style.display = "block";
                        imgEl.style.margin = "10px 0";
                        imgEl.style.borderRadius = "8px";
                        contentDiv.appendChild(imgEl);
                    } else {
                        const errText = document.createElement("span");
                        errText.innerText = `[${chrome.i18n.getMessage("textImageLoadFailed", [imgId])}]`;
                        errText.style.color = "red";
                        contentDiv.appendChild(errText);
                    }
                } else if (part.trim() !== '') {
                    // 处理换行
                    const paragraphs = part.split('\n');
                    paragraphs.forEach(p => {
                        if (p.trim() === '') return;
                        const pEl = document.createElement("p");
                        pEl.innerText = p;
                        pEl.style.margin = "8px 0";
                        contentDiv.appendChild(pEl);
                    });
                }
            });

            entry.appendChild(contentDiv);
            container.appendChild(entry);
        }

        // 把渲染用的 DOM 放到页面中（不可见），html2pdf 需要它在文档树里或直接接受元素
        const renderContainer = document.getElementById("pdf-render-container");
        renderContainer.innerHTML = '';
        renderContainer.appendChild(container);
        renderContainer.style.display = 'block';

        // 配置 html2pdf
        const opt = {
            margin:       10,
            filename:     'nideriji_export.pdf',
            image:        { type: 'jpeg', quality: 0.98 },
            html2canvas:  { scale: 2, useCORS: true },
            jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
        };

        // 获取 Blob 而不是直接保存，以便兼容现有的下载流
        // html2pdf().set(opt).from(container).outputPdf('blob') 即可
        return new Promise((resolve, reject) => {
            window.html2pdf().set(opt).from(container).outputPdf('blob').then(pdfBlob => {
                // 清理 Blob URLs 释放内存
                imageUrlMap.forEach(url => URL.revokeObjectURL(url));
                renderContainer.style.display = 'none';
                renderContainer.innerHTML = '';
                resolve({ blob: pdfBlob, ext: 'pdf' });
            }).catch(err => {
                imageUrlMap.forEach(url => URL.revokeObjectURL(url));
                renderContainer.style.display = 'none';
                reject(err);
            });
        });
    }
};

export const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    chrome.downloads.download({
        url: url,
        filename: filename,
        saveAs: true
    });
};
