// Локальная библиотека сохраняется в IndexedDB вместе с содержимым загруженных файлов.
const DATABASE_NAME = "file-assembler";
const STORE_NAME = "items";
const DATABASE_VERSION = 1;
const DOCUMENT_FORMATS = {
    text: { extension: "txt", mimeType: "text/plain" },
    pdf: { extension: "pdf", mimeType: "application/pdf" },
    docx: { extension: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
    xlsx: { extension: "xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
    pptx: { extension: "pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }
};
const DEFAULT_DEPARTMENTS = [
    { id: "study", name: "Учёба", color: "purple" },
    { id: "work", name: "Работа", color: "blue" },
    { id: "games", name: "Игры", color: "green" },
    { id: "personal", name: "Личное", color: "orange" }
];
const viewInfo = {
    home: { title: "Главная", description: "Обзор вашей библиотеки и недавно изменённых файлов." },
    files: { title: "Все файлы", description: "Файлы и папки из всех разделов." },
    favorites: { title: "Избранное", description: "Файлы и папки, которые вы отметили звёздочкой." },
    recent: { title: "Недавние", description: "Последние файлы, которые вы открывали или изменяли." },
    trash: { title: "Корзина", description: "Удалённые элементы можно восстановить или удалить навсегда." },
    departments: { title: "Отделы", description: "Создавайте и переименовывайте собственные отделы." },
    settings: { title: "Хранилище в браузере", description: "Файлы и папки хранятся локально в IndexedDB этого браузера." },
    profile: { title: "Профиль", description: "Профиль этого браузера." },
    help: { title: "Как пользоваться", description: "Создавайте TXT, PDF, DOCX, XLSX и PPTX прямо здесь или копируйте файлы с компьютера." }
};

const contentPanel = document.querySelector("#content-panel");
const navigationItems = document.querySelector(".navigation");
const customDepartments = document.querySelector("#custom-departments");
const searchInput = document.querySelector("#file-search");
const storageUsage = document.querySelector("#storage-usage");
const storageProgress = document.querySelector("#storage-progress");
const themeButton = document.querySelector("#theme-toggle");
const themeIcon = document.querySelector("#theme-icon");
const themeLabel = document.querySelector("#theme-label");
const profileLink = document.querySelector(".profile-link");
const dialog = document.querySelector("#item-dialog");
const itemForm = document.querySelector("#item-form");
const dialogTitle = document.querySelector("#dialog-title");
const itemNameInput = document.querySelector("#item-name");
const fileInput = document.querySelector("#item-file");
const browserFileInput = document.querySelector("#browser-file-input");
const folderDirectoryInput = document.querySelector("#folder-directory-input");
const textContentInput = document.querySelector("#item-content");
const documentFormatField = document.querySelector("#document-format-field");
const documentFormatSelect = document.querySelector("#document-format");
const documentFormatHint = document.querySelector("#document-format-hint");
const pptxEditorField = document.querySelector("#pptx-editor-field");
const pptxSlidesContainer = document.querySelector("#pptx-slides");
const filePickerField = document.querySelector("#file-picker-field");
const textEditorField = document.querySelector("#text-editor-field");
const locationField = document.querySelector("#location-field");
const locationSelect = document.querySelector("#item-location");
const formError = document.querySelector("#form-error");

let database;
let currentView = "home";
let currentFolderId = null;
let folderHistory = [];
let searchTerm = "";
let editorMode = "document";
let editingId = null;
let editingDepartment = false;
let moveOnly = false;
let activeDocumentFormat = "text";
let pptxSlides = [];
let notice = "";
let selectedTheme = "system";
const systemColorScheme = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

// Открывает базу браузера и создаёт хранилище при первом запуске.
function openDatabase() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) {
            reject(new Error("Этот браузер не поддерживает локальное хранилище файлов."));
            return;
        }

        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: "id" });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Не удалось открыть хранилище."));
    });
}

// Выполняет одну операцию IndexedDB и ждёт завершения транзакции.
function withItemsStore(mode, operation) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, mode);
        let result;

        try {
            const request = operation(transaction.objectStore(STORE_NAME));
            if (request) {
                request.onsuccess = () => {
                    result = request.result;
                };
                request.onerror = () => reject(request.error || new Error("Ошибка доступа к хранилищу."));
            }
        } catch (error) {
            reject(error);
            return;
        }

        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error || new Error("Не удалось сохранить изменения."));
        transaction.onabort = () => reject(transaction.error || new Error("Операция с хранилищем отменена."));
    });
}

function getItems() {
    return withItemsStore("readonly", (store) => store.getAll());
}

function saveItem(item) {
    return withItemsStore("readwrite", (store) => store.put(item));
}

// Добавляет стартовые отделы один раз; уже созданные пользователем данные не перезаписываются.
async function ensureDefaultDepartments() {
    const items = await getItems();
    const existingIds = new Set(items.map((item) => item.id));
    const now = Date.now();
    const missing = DEFAULT_DEPARTMENTS
        .filter((department) => !existingIds.has(department.id))
        .map((department) => ({
            ...department,
            type: "folder",
            parentId: null,
            isDepartment: true,
            isDefault: true,
            isFavorite: false,
            isTrashed: false,
            createdAt: now,
            updatedAt: now
        }));

    if (missing.length) {
        await withItemsStore("readwrite", (store) => {
            missing.forEach((item) => store.put(item));
        });
    }
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function createId() {
    return window.crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function escapeXml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;"
    })[character]);
}

function concatenateBytes(chunks) {
    const result = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0));
    let offset = 0;
    chunks.forEach((chunk) => {
        result.set(chunk, offset);
        offset += chunk.length;
    });
    return result;
}

function getCrc32(bytes) {
    let crc = 0xffffffff;
    bytes.forEach((byte) => {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) {
            crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
        }
    });
    return (crc ^ 0xffffffff) >>> 0;
}

function createOfficeArchive(entries) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let localOffset = 0;

    entries.forEach(([path, content]) => {
        const name = encoder.encode(path);
        const data = encoder.encode(content);
        const crc = getCrc32(data);
        const localHeader = new Uint8Array(30 + name.length);
        const localView = new DataView(localHeader.buffer);
        localView.setUint32(0, 0x04034b50, true);
        localView.setUint16(4, 20, true);
        localView.setUint16(6, 0x0800, true);
        localView.setUint16(8, 0, true);
        localView.setUint32(14, crc, true);
        localView.setUint32(18, data.length, true);
        localView.setUint32(22, data.length, true);
        localView.setUint16(26, name.length, true);
        localHeader.set(name, 30);
        localParts.push(localHeader, data);

        const centralHeader = new Uint8Array(46 + name.length);
        const centralView = new DataView(centralHeader.buffer);
        centralView.setUint32(0, 0x02014b50, true);
        centralView.setUint16(4, 20, true);
        centralView.setUint16(6, 20, true);
        centralView.setUint16(8, 0x0800, true);
        centralView.setUint16(10, 0, true);
        centralView.setUint32(16, crc, true);
        centralView.setUint32(20, data.length, true);
        centralView.setUint32(24, data.length, true);
        centralView.setUint16(28, name.length, true);
        centralView.setUint32(42, localOffset, true);
        centralHeader.set(name, 46);
        centralParts.push(centralHeader);
        localOffset += localHeader.length + data.length;
    });

    const centralDirectory = concatenateBytes(centralParts);
    const endRecord = new Uint8Array(22);
    const endView = new DataView(endRecord.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, entries.length, true);
    endView.setUint16(10, entries.length, true);
    endView.setUint32(12, centralDirectory.length, true);
    endView.setUint32(16, localOffset, true);
    return new Blob([...localParts, centralDirectory, endRecord], { type: "application/zip" });
}

function createDocx(content) {
    const paragraphs = content.split(/\r?\n/).map((line) => (
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`
    )).join("");
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    return createOfficeArchive([
        ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
        ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
        ["word/document.xml", documentXml]
    ]);
}

function getColumnName(columnNumber) {
    let name = "";
    while (columnNumber > 0) {
        columnNumber -= 1;
        name = String.fromCharCode(65 + (columnNumber % 26)) + name;
        columnNumber = Math.floor(columnNumber / 26);
    }
    return name;
}

function createXlsx(content) {
    const rows = content.split(/\r?\n/).map((line, rowIndex) => {
        const cells = line.split("\t").map((value, columnIndex) => (
            `<c r="${getColumnName(columnIndex + 1)}${rowIndex + 1}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
        )).join("");
        return `<row r="${rowIndex + 1}">${cells}</row>`;
    }).join("");
    return createOfficeArchive([
        ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
        ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
        ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Лист1" sheetId="1" r:id="rId1"/></sheets></workbook>`],
        ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
        ["xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`]
    ]);
}

function wrapText(text, maxLength) {
    const words = text.split(/\s+/);
    const lines = [];
    let line = "";
    words.forEach((word) => {
        if (word.length > maxLength) {
            if (line) lines.push(line);
            line = "";
            for (let index = 0; index < word.length; index += maxLength) {
                lines.push(word.slice(index, index + maxLength));
            }
        } else if (line && line.length + word.length + 1 > maxLength) {
            lines.push(line);
            line = word;
        } else {
            line += `${line ? " " : ""}${word}`;
        }
    });
    if (line || !lines.length) lines.push(line);
    return lines;
}

function createPptxSlide(title, content) {
    const lines = String(content || "").split(/\r?\n/).flatMap((line) => wrapText(line, 72));
    const textParagraphs = lines.map((line) => (
        `<a:p><a:r><a:rPr lang="ru-RU" sz="1800"/><a:t xml:space="preserve">${escapeXml(line)}</a:t></a:r><a:endParaRPr lang="ru-RU" sz="1800"/></a:p>`
    )).join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="2" name="Заголовок"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="274320"/><a:ext cx="8229600" cy="822960"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ru-RU" sz="2800" b="1"/><a:t>${escapeXml(title)}</a:t></a:r><a:endParaRPr lang="ru-RU" sz="2800"/></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Содержимое"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="1280160"/><a:ext cx="8229600" cy="3657600"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${textParagraphs}</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
}

function createPptx(slides) {
    const presentationSlides = slides.length ? slides : [{ title: "Слайд 1", content: "" }];
    const entries = [
        ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>${presentationSlides.map((_, index) => `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("")}</Types>`],
        ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`],
        ["ppt/presentation.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${presentationSlides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`).join("")}</p:sldIdLst><p:sldSz cx="9144000" cy="5143500" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
        ["ppt/_rels/presentation.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>${presentationSlides.map((_, index) => `<Relationship Id="rId${index + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${index + 1}.xml"/>`).join("")}</Relationships>`],
        ["ppt/slideMasters/slideMaster1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/><p:sldLayoutIdLst><p:sldLayoutId id="1" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`],
        ["ppt/slideMasters/_rels/slideMaster1.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`],
        ["ppt/slideLayouts/slideLayout1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1"><p:cSld name="Пустой"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`],
        ["ppt/slideLayouts/_rels/slideLayout1.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`],
        ["ppt/theme/theme1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2><a:accent1><a:srgbClr val="4F81BD"/></a:accent1><a:accent2><a:srgbClr val="C0504D"/></a:accent2><a:accent3><a:srgbClr val="9BBB59"/></a:accent3><a:accent4><a:srgbClr val="8064A2"/></a:accent4><a:accent5><a:srgbClr val="4BACC6"/></a:accent5><a:accent6><a:srgbClr val="F79646"/></a:accent6><a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`],
        ...presentationSlides.map((slide, index) => [`ppt/slides/slide${index + 1}.xml`, createPptxSlide(slide.title || `Слайд ${index + 1}`, slide.content)]),
        ...presentationSlides.map((_, index) => [`ppt/slides/_rels/slide${index + 1}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`])
    ];
    return createOfficeArchive(entries);
}

function createPdf(content) {
    const canvas = document.createElement("canvas");
    canvas.width = 1190;
    canvas.height = 1684;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Не удалось создать PDF в этом браузере.");

    context.scale(2, 2);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 595, 842);
    context.fillStyle = "#111111";
    context.font = "15px Arial, sans-serif";
    const lines = [];
    content.split(/\r?\n/).forEach((paragraph) => {
        if (!paragraph) {
            lines.push("");
            return;
        }
        let line = "";
        paragraph.split(/\s+/).forEach((word) => {
            if (line && context.measureText(`${line} ${word}`).width > 495) {
                lines.push(line);
                line = word;
            } else {
                line += `${line ? " " : ""}${word}`;
            }
        });
        lines.push(line);
    });

    const linesPerPage = 35;
    const pageImages = [];
    for (let offset = 0; offset < Math.max(lines.length, 1); offset += linesPerPage) {
        if (offset > 0) {
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, 595, 842);
            context.fillStyle = "#111111";
        }
        lines.slice(offset, offset + linesPerPage).forEach((line, index) => {
            context.fillText(line, 50, 58 + index * 21);
        });
        const base64 = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
        const binary = window.atob(base64);
        const image = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index += 1) image[index] = binary.charCodeAt(index);
        pageImages.push(image);
    }

    const encoder = new TextEncoder();
    const objects = [
        encoder.encode("<< /Type /Catalog /Pages 2 0 R >>"),
        encoder.encode(`<< /Type /Pages /Kids [${pageImages.map((_, index) => `${3 + index * 3} 0 R`).join(" ")}] /Count ${pageImages.length} >>`)
    ];
    pageImages.forEach((image, index) => {
        const pageId = 3 + index * 3;
        const imageId = pageId + 1;
        const contentId = pageId + 2;
        objects.push(encoder.encode(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`));
        objects.push(concatenateBytes([
            encoder.encode(`<< /Type /XObject /Subtype /Image /Width 1190 /Height 1684 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`),
            image,
            encoder.encode("\nendstream")
        ]));
        const stream = encoder.encode("q\n595 0 0 842 0 0 cm\n/Im0 Do\nQ\n");
        objects.push(concatenateBytes([
            encoder.encode(`<< /Length ${stream.length} >>\nstream\n`),
            stream,
            encoder.encode("endstream")
        ]));
    });

    const parts = [encoder.encode("%PDF-1.4\n")];
    const offsets = [0];
    let byteOffset = parts[0].length;
    objects.forEach((object, index) => {
        offsets.push(byteOffset);
        const chunk = concatenateBytes([
            encoder.encode(`${index + 1} 0 obj\n`),
            object,
            encoder.encode("\nendobj\n")
        ]);
        parts.push(chunk);
        byteOffset += chunk.length;
    });
    const xrefOffset = byteOffset;
    const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    parts.push(encoder.encode(xref));
    return new Blob(parts, { type: DOCUMENT_FORMATS.pdf.mimeType });
}

function createDocumentBlob(format, content, name, slides) {
    if (format === "pdf") return createPdf(content);
    if (format === "docx") return createDocx(content);
    if (format === "xlsx") return createXlsx(content);
    if (format === "pptx") return createPptx(slides || [{ title: getPptxTitleFromName(name), content }]);
    return new Blob([content], { type: "text/plain;charset=utf-8" });
}

function formatBytes(bytes) {
    if (!bytes) return "0 Б";
    const units = ["Б", "КБ", "МБ", "ГБ"];
    const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / (1024 ** unitIndex)).toFixed(unitIndex ? 1 : 0)} ${units[unitIndex]}`;
}

function findItem(items, id) {
    return items.find((item) => item.id === id);
}

function getFolderPath(items, folderId) {
    const names = [];
    let folder = findItem(items, folderId);

    while (folder) {
        names.unshift(folder.name);
        folder = folder.parentId ? findItem(items, folder.parentId) : null;
    }

    return names.join(" / ");
}

function isWithinFolder(items, folderId, possibleAncestorId) {
    let folder = findItem(items, folderId);
    while (folder && folder.parentId) {
        if (folder.parentId === possibleAncestorId) return true;
        folder = findItem(items, folder.parentId);
    }
    return false;
}

function updateStorage(items) {
    const usedBytes = items
        .filter((item) => item.type === "file")
        .reduce((sum, item) => sum + (item.size || 0), 0);
    const capacity = 1_000_000_000_000;

    storageUsage.textContent = `${formatBytes(usedBytes)} / 1 ТБ`;
    storageProgress.style.width = `${Math.min((usedBytes / capacity) * 100, 100)}%`;
}

function renderCustomDepartments(items) {
    DEFAULT_DEPARTMENTS.forEach((department) => {
        const item = findItem(items, department.id);
        const link = navigationItems.querySelector(`.nav-item[data-view="${department.id}"]`);
        if (item && link) {
            link.innerHTML = `<span class="dot ${department.color}-dot"></span>${escapeHtml(item.name)}`;
        }
    });

    customDepartments.innerHTML = items
        .filter((item) => item.type === "folder" && item.isDepartment && !item.isDefault && !item.isTrashed)
        .sort((a, b) => a.name.localeCompare(b.name, "ru"))
        .map((item) => `
            <a href="#" class="nav-item" data-view="${escapeHtml(item.id)}">
                <span class="dot custom-dot"></span>
                ${escapeHtml(item.name)}
            </a>
        `).join("");
}

function getNewParentId() {
    if (currentFolderId) return currentFolderId;
    if (!viewInfo[currentView] && currentView !== "home") return currentView;
    return null;
}

function createToolbar() {
    if (currentView === "settings" || currentView === "help" || currentView === "trash") return "";
    if (currentView === "departments") {
        return '<button class="primary-button" data-action="create-department">＋ Создать отдел</button>';
    }

    return `
        <div class="toolbar-actions">
            <button class="primary-button" data-action="create-document">＋ Создать файл</button>
            <button class="secondary-button" data-action="upload-files">↑ Загрузить файлы</button>
            <button class="secondary-button" data-action="upload-folder">📁 Загрузить папку</button>
            <button class="secondary-button" data-action="create-folder">＋ Новая папка</button>
        </div>
    `;
}

function createItemCard(item, items) {
    const isFolder = item.type === "folder";
    const location = item.parentId ? getFolderPath(items, item.parentId) : "Верхний уровень";
    const favoriteButton = `
        <button class="item-action" data-action="toggle-favorite" data-id="${escapeHtml(item.id)}"
            aria-label="${item.isFavorite ? "Убрать из избранного" : "Добавить в избранное"}">
            ${item.isFavorite ? "★" : "☆"}
        </button>
    `;
    const actions = item.isTrashed
        ? `
            <button class="item-action" data-action="restore-item" data-id="${escapeHtml(item.id)}">Восстановить</button>
            <button class="item-action danger-action" data-action="delete-item" data-id="${escapeHtml(item.id)}">Удалить навсегда</button>
        `
        : `
            ${isFolder
                ? `<button class="item-action" data-action="open-folder" data-id="${escapeHtml(item.id)}">Открыть</button>`
                : `<button class="item-action" data-action="download-file" data-id="${escapeHtml(item.id)}">Скачать</button>`}
            ${favoriteButton}
            ${item.isDepartment ? "" : `<button class="item-action" data-action="move-item" data-id="${escapeHtml(item.id)}">Переместить</button>`}
            <button class="item-action" data-action="edit-item" data-id="${escapeHtml(item.id)}">Изменить</button>
            ${item.isDefault ? "" : `<button class="item-action danger-action" data-action="trash-item" data-id="${escapeHtml(item.id)}">В корзину</button>`}
        `;
    const detail = isFolder
        ? `${items.filter((child) => child.parentId === item.id && !child.isTrashed).length} элементов`
        : `${formatBytes(item.size || 0)} · ${escapeHtml(location)}`;

    return `
        <article class="file-card ${isFolder ? "folder-card" : "document-card"}">
            <div class="item-card-heading">
                <span class="item-icon">${isFolder ? "📁" : (item.isTextDocument ? "📝" : "📄")}</span>
                <div class="item-card-title">
                    <h3>${escapeHtml(item.name)}</h3>
                    <p>${detail}</p>
                </div>
            </div>
            <div class="item-card-actions">${actions}</div>
        </article>
    `;
}

function createItemsGrid(items, entries) {
    if (!entries.length) {
        return `<div class="empty-state">${searchTerm ? "Ничего не найдено по этому запросу." : "В этом разделе пока пусто."}</div>`;
    }

    return `<div class="file-grid">${entries.map((item) => createItemCard(item, items)).join("")}</div>`;
}

function renderHome(items) {
    const activeItems = items.filter((item) => !item.isTrashed);
    if (searchTerm) {
        return `
            <div class="section-page">
                <h1>Результаты поиска</h1>
                <p>Совпадения по названию файлов и папок.</p>
                ${createItemsGrid(items, activeItems.filter((item) => item.name.toLocaleLowerCase("ru").includes(searchTerm)))}
            </div>
        `;
    }

    const fileCount = activeItems.filter((item) => item.type === "file").length;
    const folderCount = activeItems.filter((item) => item.type === "folder").length;
    const favoriteCount = activeItems.filter((item) => item.isFavorite).length;
    const recentItems = activeItems
        .filter((item) => item.type === "file" && item.lastOpenedAt)
        .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
        .slice(0, 4);

    return `
        <div class="welcome">
            <div>
                <h1>Ваши файлы<br>в идеальном порядке</h1>
                <p>Создавайте документы здесь или добавляйте файлы и целые папки с компьютера.</p>
                <div class="welcome-actions">
                    <button class="primary-button" data-action="create-document">＋ Создать файл</button>
                    <button class="secondary-button" data-action="upload-files">↑ Загрузить файлы</button>
                    <button class="secondary-button" data-action="upload-folder">📁 Загрузить папку</button>
                </div>
            </div>
            <div class="welcome-icon">📁</div>
        </div>
        <div class="stats-grid">
            <div class="stat-card"><strong>${fileCount}</strong><span>Файлов</span></div>
            <div class="stat-card"><strong>${folderCount}</strong><span>Папок</span></div>
            <div class="stat-card"><strong>${favoriteCount}</strong><span>В избранном</span></div>
        </div>
        <div class="section-header"><h2>Недавно открытые</h2></div>
        ${createItemsGrid(items, recentItems)}
    `;
}

function renderDepartmentOverview(items) {
    const departments = items.filter((item) => item.type === "folder" && item.isDepartment && !item.isTrashed);
    return createItemsGrid(items, departments);
}

function getNoticeMarkup() {
    if (!notice) return "";
    const markup = `<p class="notice-message" role="status">${escapeHtml(notice)}</p>`;
    notice = "";
    return markup;
}

// Формирует содержимое выбранного раздела, не перезагружая страницу.
async function render() {
    const items = await getItems();
    const currentFolder = currentFolderId ? findItem(items, currentFolderId) : null;
    const currentDepartment = findItem(items, currentView);
    const isFolderView = Boolean(currentFolder && !currentFolder.isTrashed);
    const config = viewInfo[currentView] || {
        title: currentFolder ? currentFolder.name : (currentDepartment ? currentDepartment.name : "Раздел"),
        description: currentFolder
            ? `Содержимое папки «${escapeHtml(currentFolder.name)}».`
            : (currentDepartment ? `Файлы и папки отдела «${escapeHtml(currentDepartment.name)}».` : "")
    };

    renderCustomDepartments(items);
    updateStorage(items);
    navigationItems.querySelectorAll(".nav-item[data-view]").forEach((item) => {
        item.classList.toggle("active", item.dataset.view === currentView);
    });

    if (currentView === "home" && !isFolderView) {
        contentPanel.innerHTML = `${getNoticeMarkup()}${renderHome(items)}`;
        return;
    }

    if (currentView === "settings" && !isFolderView) {
        contentPanel.innerHTML = `
            <div class="section-page">
                ${getNoticeMarkup()}
                <h1>${config.title}</h1>
                <p>${config.description}</p>
                <div class="info-panel">Сейчас занято <strong>${formatBytes(items.filter((item) => item.type === "file").reduce((sum, item) => sum + (item.size || 0), 0))}</strong>.
                Данные не отправляются на сервер и доступны только в этом браузере.</div>
            </div>
        `;
        return;
    }

    if (currentView === "profile" && !isFolderView) {
        contentPanel.innerHTML = `
            <div class="section-page">
                ${getNoticeMarkup()}
                <h1>${config.title}</h1>
                <p>${config.description}</p>
                <div class="profile-panel">
                    <div class="profile-avatar">👤</div>
                    <div><h2>Локальный профиль</h2><p>Данные хранятся только в этом браузере. Вход через онлайн-аккаунт пока не подключён.</p></div>
                </div>
            </div>
        `;
        return;
    }

    if (currentView === "help" && !isFolderView) {
        contentPanel.innerHTML = `
            <div class="section-page">
                ${getNoticeMarkup()}
                <h1>${config.title}</h1>
                <p>${config.description}</p>
                <div class="info-panel">
                    <p><strong>Создать файл:</strong> выберите TXT, PDF, DOCX, XLSX или PPTX, укажите имя, введите содержимое и сохраните. Для TXT можно указать любое расширение.</p>
                    <p><strong>Таблица XLSX:</strong> разделяйте столбцы табуляцией, а строки — переносом строки.</p>
                    <p><strong>Редактировать PPTX:</strong> нажмите «Изменить» на карточке созданной презентации, чтобы менять заголовки и текст слайдов, а также добавлять или удалять слайды.</p>
                    <p><strong>Добавить файлы:</strong> нажмите «Загрузить файлы» и выберите один или несколько файлов. В окне выбора можно открыть папку «Загрузки» браузера и выбрать скачанные файлы.</p>
                    <p><strong>Добавить папку:</strong> нажмите «Загрузить папку». Файлы и структура вложенных папок сохранятся в хранилище браузера без изменения содержимого файлов.</p>
                    <p><strong>Папки и отделы:</strong> создавайте папки в любом разделе, открывайте их и редактируйте названия.</p>
                    <p><strong>Управление:</strong> используйте кнопки на карточках, чтобы переименовать, переместить, добавить в избранное или удалить элемент.</p>
                </div>
            </div>
        `;
        return;
    }

    let entries;
    let title = isFolderView ? currentFolder.name : config.title;
    let description = isFolderView ? `Содержимое папки «${escapeHtml(currentFolder.name)}».` : config.description;

    if (currentView === "trash" && !isFolderView) {
        entries = items.filter((item) => {
            if (!item.isTrashed) return false;
            const parent = item.parentId ? findItem(items, item.parentId) : null;
            return !parent || !parent.isTrashed;
        });
    } else if (currentView === "favorites" && !isFolderView) {
        entries = items.filter((item) => item.isFavorite && !item.isTrashed);
    } else if (currentView === "recent" && !isFolderView) {
        entries = items
            .filter((item) => item.type === "file" && !item.isTrashed)
            .sort((a, b) => (b.lastOpenedAt || b.updatedAt) - (a.lastOpenedAt || a.updatedAt));
    } else if (currentView === "departments" && !isFolderView) {
        contentPanel.innerHTML = `
            <div class="section-page">
                ${getNoticeMarkup()}
                <div class="page-heading"><div><h1>${config.title}</h1><p>${config.description}</p></div>${createToolbar()}</div>
                ${renderDepartmentOverview(items)}
            </div>
        `;
        return;
    } else if (isFolderView) {
        title = currentFolder.name;
        entries = items.filter((item) => item.parentId === currentFolder.id && !item.isTrashed);
    } else if (currentView === "files") {
        entries = items.filter((item) => !item.isTrashed);
    } else if (items.some((item) => item.id === currentView && item.isDepartment && !item.isTrashed)) {
        entries = items.filter((item) => item.parentId === currentView && !item.isTrashed);
    } else {
        entries = items.filter((item) => item.parentId === null && !item.isTrashed);
    }

    if (searchTerm) {
        entries = entries.filter((item) => item.name.toLocaleLowerCase("ru").includes(searchTerm));
    }

    const backButton = folderHistory.length
        ? '<button class="secondary-button back-button" data-action="go-back">← Назад</button>'
        : "";
    contentPanel.innerHTML = `
        <div class="section-page">
            ${getNoticeMarkup()}
            ${backButton}
            <div class="page-heading">
                <div><h1>${escapeHtml(title)}</h1><p>${description}</p></div>
                ${createToolbar()}
            </div>
            ${createItemsGrid(items, entries)}
        </div>
    `;
}

function openView(viewName) {
    currentView = viewName;
    currentFolderId = null;
    folderHistory = [];
    searchTerm = searchInput.value.trim().toLocaleLowerCase("ru");
    render().catch(showFatalError);
}

function applyTheme(theme) {
    selectedTheme = theme;
    const effectiveTheme = theme === "system"
        ? (systemColorScheme && systemColorScheme.matches ? "light" : "dark")
        : theme;
    const themeNames = {
        system: "Как на устройстве",
        light: "Светлая",
        dark: "Тёмная"
    };
    const themeIcons = { system: "◐", light: "☀", dark: "☾" };
    document.body.dataset.theme = effectiveTheme;
    themeLabel.textContent = themeNames[theme];
    themeIcon.textContent = themeIcons[theme];
    themeButton.setAttribute("aria-label", `Тема: ${themeNames[theme]}`);
    themeButton.title = `Тема: ${themeNames[theme]}. Нажмите, чтобы изменить.`;
}

function loadTheme() {
    try {
        const savedTheme = window.localStorage.getItem("file-assembler-theme");
        applyTheme(["system", "light", "dark"].includes(savedTheme) ? savedTheme : "light");
    } catch (error) {
        console.error("Не удалось прочитать настройку темы.", error);
        applyTheme("light");
    }
}

function openFolder(folder) {
    folderHistory.push({ folderId: currentFolderId, view: currentView });
    currentFolderId = folder.id;
    if (folder.isDepartment) currentView = folder.id;
    render().catch(showFatalError);
}

function getFolderOptions(items, itemBeingEdited) {
    return items
        .filter((item) => {
            if (item.type !== "folder" || item.isTrashed || item.id === (itemBeingEdited && itemBeingEdited.id)) return false;
            return !(itemBeingEdited && isWithinFolder(items, item.id, itemBeingEdited.id));
        })
        .sort((a, b) => getFolderPath(items, a.id).localeCompare(getFolderPath(items, b.id), "ru"));
}

function updateDocumentFormatHint() {
    const formatHints = {
        text: "Текст можно сохранить с расширением TXT или любым другим.",
        pdf: "Содержимое будет оформлено как PDF-документ.",
        docx: "Содержимое будет оформлено как документ Word.",
        xlsx: "Для XLSX разделяйте столбцы табуляцией, а строки — переносом строки.",
        pptx: "Настройте заголовок и текст каждого слайда ниже."
    };
    documentFormatHint.textContent = formatHints[documentFormatSelect.value];
}

function getPptxTitleFromName(name) {
    return name.replace(/\.[^./\\]*$/, "") || "Слайд 1";
}

function readPptxSlides() {
    return Array.from(pptxSlidesContainer.querySelectorAll(".pptx-slide-editor")).map((slide) => ({
        title: slide.querySelector(".pptx-slide-title").value,
        content: slide.querySelector(".pptx-slide-content").value
    }));
}

function renderPptxSlides(slides) {
    pptxSlides = slides.length
        ? slides.map((slide, index) => ({
            title: String(slide.title || `Слайд ${index + 1}`),
            content: String(slide.content || "")
        }))
        : [{ title: "Слайд 1", content: "" }];
    pptxSlidesContainer.innerHTML = pptxSlides.map((slide, index) => `
        <section class="pptx-slide-editor">
            <div class="pptx-slide-heading">
                <h3>Слайд ${index + 1}</h3>
                <button class="item-action danger-action" type="button" data-action="remove-pptx-slide" data-index="${index}" ${pptxSlides.length === 1 ? "disabled" : ""}>Удалить</button>
            </div>
            <label>Заголовок слайда
                <input class="pptx-slide-title" type="text" maxlength="160" value="${escapeHtml(slide.title)}">
            </label>
            <label>Текст слайда
                <textarea class="pptx-slide-content" rows="5">${escapeHtml(slide.content)}</textarea>
            </label>
        </section>
    `).join("");
}

function serializePptxSlides(slides) {
    return slides.map((slide) => [slide.title, slide.content].filter(Boolean).join("\n")).join("\n\n");
}

function setDocumentFormat(format, updateName) {
    if (activeDocumentFormat === "pptx" && format !== "pptx") {
        pptxSlides = readPptxSlides();
        textContentInput.value = serializePptxSlides(pptxSlides);
    } else if (activeDocumentFormat !== "pptx" && format === "pptx") {
        renderPptxSlides([{
            title: getPptxTitleFromName(itemNameInput.value),
            content: textContentInput.value
        }]);
    }

    activeDocumentFormat = format;
    documentFormatSelect.value = format;
    textEditorField.hidden = format === "pptx";
    pptxEditorField.hidden = format !== "pptx";
    if (updateName) setDocumentNameExtension(DOCUMENT_FORMATS[format].extension);
    updateDocumentFormatHint();
}

function setDocumentNameExtension(extension) {
    const currentName = itemNameInput.value.trim();
    const baseName = currentName.replace(/\.[^./\\]*$/, "");
    itemNameInput.value = `${baseName || "Новый файл"}.${extension}`;
}

function getDocumentFormatFromName(name) {
    const extensionMatch = name.match(/\.([^.\/\\]+)$/);
    if (!extensionMatch) return "text";
    return Object.keys(DOCUMENT_FORMATS).find((format) =>
        DOCUMENT_FORMATS[format].extension === extensionMatch[1].toLocaleLowerCase("ru")
    ) || "text";
}

// Открывает форму для файла, презентации, загрузки или папки.
async function openEditor(mode, item, parentId, isDepartment, moveItemOnly) {
    const items = await getItems();
    editorMode = mode;
    editingId = item ? item.id : null;
    editingDepartment = Boolean(isDepartment || (item && item.isDepartment));
    moveOnly = Boolean(moveItemOnly);
    itemForm.reset();
    formError.textContent = "";
    filePickerField.hidden = mode !== "upload" || moveOnly;
    documentFormatField.hidden = mode !== "document" || moveOnly;
    textEditorField.hidden = mode !== "document" || moveOnly;
    pptxEditorField.hidden = true;
    locationField.hidden = moveOnly || (mode === "folder" && editingDepartment);
    fileInput.required = mode === "upload" && !item && !moveOnly;
    itemNameInput.readOnly = moveOnly;

    if (mode === "document") {
        dialogTitle.textContent = item ? "Редактировать файл" : "Создать файл";
        itemNameInput.value = item ? item.name : "Новый файл.txt";
        documentFormatSelect.value = item ? (item.documentFormat || "text") : "text";
        activeDocumentFormat = documentFormatSelect.value;
        const content = item
            ? (typeof item.documentContent === "string" ? item.documentContent : (item.blob ? await item.blob.text() : ""))
            : "";
        textContentInput.value = content;
        const presentationSlides = item && Array.isArray(item.presentationSlides)
            ? item.presentationSlides
            : [{ title: getPptxTitleFromName(itemNameInput.value), content }];
        renderPptxSlides(presentationSlides);
        updateDocumentFormatHint();
        textEditorField.hidden = activeDocumentFormat === "pptx";
        pptxEditorField.hidden = activeDocumentFormat !== "pptx";
    } else if (mode === "upload") {
        dialogTitle.textContent = item ? "Изменить файл" : "Добавить файл с компьютера";
        itemNameInput.value = item ? item.name : "";
        document.querySelector("#file-picker-hint").textContent = item
            ? `Текущий файл: ${item.name}. Выберите новый, чтобы заменить его.`
            : "Выбранный файл будет скопирован в хранилище этого браузера.";
    } else {
        dialogTitle.textContent = editingDepartment
            ? (item ? "Переименовать отдел" : "Создать отдел")
            : (item ? "Переименовать папку" : "Создать папку");
        itemNameInput.value = item ? item.name : "";
    }

    const options = getFolderOptions(items, item);
    locationSelect.innerHTML = `<option value="">Верхний уровень</option>${options.map((folder) => `
        <option value="${escapeHtml(folder.id)}">${escapeHtml(getFolderPath(items, folder.id))}</option>
    `).join("")}`;
    locationSelect.value = item ? (item.parentId || "") : (parentId || "");
    if (moveOnly) {
        dialogTitle.textContent = "Переместить элемент";
        locationField.hidden = false;
    }
    dialog.showModal();
    if (moveOnly) locationSelect.focus();
    else itemNameInput.focus();
}

function showFormError(message) {
    formError.textContent = message;
}

function checkDuplicateName(items, name, parentId, excludedId) {
    return items.some((item) =>
        item.id !== excludedId &&
        !item.isTrashed &&
        item.parentId === parentId &&
        item.name.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru")
    );
}

// Сохраняет файл или презентацию, копию выбранного файла или новую папку.
async function saveFromForm(event) {
    event.preventDefault();
    formError.textContent = "";

    const items = await getItems();
    const existing = editingId ? findItem(items, editingId) : null;
    let name = itemNameInput.value.trim();
    const selectedFile = fileInput.files[0];
    let parentId = editingDepartment ? null : (locationSelect.value || null);

    if (!name) {
        showFormError("Введите название.");
        return;
    }
    if (editorMode === "upload" && !existing && !selectedFile) {
        showFormError("Сначала выберите файл с компьютера.");
        return;
    }
    if (checkDuplicateName(items, name, parentId, editingId)) {
        showFormError("В этой папке уже есть элемент с таким названием.");
        return;
    }

    if (moveOnly && !existing) {
        showFormError("Элемент больше не существует. Обновите страницу и попробуйте снова.");
        return;
    }

    if (moveOnly) {
        await saveItem({ ...existing, parentId, updatedAt: Date.now() });
        dialog.close();
        moveOnly = false;
        itemNameInput.readOnly = false;
        notice = parentId
            ? `Элемент перемещён в папку «${getFolderPath(items, parentId)}».`
            : "Элемент перемещён на верхний уровень.";
        await render();
        return;
    }

    const now = Date.now();
    const item = existing ? { ...existing } : {
        id: createId(),
        type: editorMode === "folder" ? "folder" : "file",
        createdAt: now,
        isFavorite: false,
        isTrashed: false
    };
    item.name = name;
    item.updatedAt = now;
    item.parentId = parentId;

    if (editorMode === "folder") {
        item.type = "folder";
        item.isDepartment = editingDepartment;
        item.color = item.color || "purple";
    } else if (editorMode === "document") {
        const format = documentFormatSelect.value;
        const presentationSlides = format === "pptx" ? readPptxSlides() : null;
        const content = format === "pptx" ? serializePptxSlides(presentationSlides) : textContentInput.value;
        const blob = createDocumentBlob(format, content, name, presentationSlides);
        item.type = "file";
        item.isTextDocument = true;
        item.documentFormat = format;
        item.documentContent = content;
        if (presentationSlides) {
            item.presentationSlides = presentationSlides;
        } else {
            delete item.presentationSlides;
        }
        item.mimeType = DOCUMENT_FORMATS[format].mimeType;
        item.blob = blob;
        item.size = blob.size;
    } else {
        item.type = "file";
        item.isTextDocument = false;
        if (selectedFile) {
            item.blob = selectedFile.slice(0, selectedFile.size, selectedFile.type);
            item.mimeType = selectedFile.type || "application/octet-stream";
            item.size = selectedFile.size;
        }
    }

    await saveItem(item);
    dialog.close();
    notice = "Изменения сохранены.";
    await render();
}

function createImportedItem(file, parentId, now) {
    return {
        id: createId(),
        type: "file",
        name: file.name,
        parentId,
        isFavorite: false,
        isTrashed: false,
        isTextDocument: false,
        mimeType: file.type || "application/octet-stream",
        blob: file.slice(0, file.size, file.type),
        size: file.size,
        createdAt: now,
        updatedAt: now
    };
}

function createImportedFolder(name, parentId, now) {
    return {
        id: createId(),
        type: "folder",
        name,
        parentId,
        isFavorite: false,
        isTrashed: false,
        isDepartment: false,
        color: "purple",
        createdAt: now,
        updatedAt: now
    };
}

async function importFiles(fileList, includeFolderPaths) {
    const files = Array.from(fileList);
    if (!files.length) return;

    const existingItems = await getItems();
    const parentId = getNewParentId();
    const itemsToSave = [];
    const childNames = new Map();
    const folderIds = new Map();
    const now = Date.now();

    existingItems
        .filter((item) => !item.isTrashed)
        .forEach((item) => {
            const parentKey = item.parentId || "";
            if (!childNames.has(parentKey)) childNames.set(parentKey, new Set());
            childNames.get(parentKey).add(item.name.toLocaleLowerCase("ru"));
        });

    function reserveName(name, destinationId) {
        const parentKey = destinationId || "";
        if (!childNames.has(parentKey)) childNames.set(parentKey, new Set());
        const names = childNames.get(parentKey);
        const normalizedName = name.toLocaleLowerCase("ru");
        if (names.has(normalizedName)) {
            throw new Error(`В выбранном расположении уже есть элемент «${name}». Переименуйте его или выберите другое расположение.`);
        }
        names.add(normalizedName);
    }

    files.forEach((file) => {
        let destinationId = parentId;
        if (includeFolderPaths) {
            const path = file.webkitRelativePath || file.name;
            const segments = path.split("/").filter(Boolean);
            if (segments.length < 2 || segments.some((segment) => segment === "." || segment === "..")) {
                throw new Error(`Не удалось определить путь файла «${file.name}» в выбранной папке.`);
            }

            let pathKey = "";
            segments.slice(0, -1).forEach((segment) => {
                pathKey = pathKey ? `${pathKey}/${segment}` : segment;
                if (!folderIds.has(pathKey)) {
                    reserveName(segment, destinationId);
                    const folder = createImportedFolder(segment, destinationId, now);
                    itemsToSave.push(folder);
                    folderIds.set(pathKey, folder.id);
                }
                destinationId = folderIds.get(pathKey);
            });
        }

        reserveName(file.name, destinationId);
        itemsToSave.push(createImportedItem(file, destinationId, now));
    });

    await withItemsStore("readwrite", (store) => {
        itemsToSave.forEach((item) => store.put(item));
    });

    const fileCount = files.length;
    const folderCount = itemsToSave.filter((item) => item.type === "folder").length;
    notice = includeFolderPaths
        ? `Загружено файлов: ${fileCount}, папок: ${folderCount}. Содержимое файлов сохранено без изменений.`
        : `Загружено файлов: ${fileCount}. Содержимое файлов сохранено без изменений.`;
    await render();
}

async function getDescendantIds(items, rootId) {
    const descendants = new Set([rootId]);
    let foundNewDescendant = true;
    while (foundNewDescendant) {
        foundNewDescendant = false;
        items.forEach((item) => {
            if (item.parentId && descendants.has(item.parentId) && !descendants.has(item.id)) {
                descendants.add(item.id);
                foundNewDescendant = true;
            }
        });
    }
    return descendants;
}

async function moveToTrash(itemId) {
    const items = await getItems();
    const idsToTrash = await getDescendantIds(items, itemId);
    await withItemsStore("readwrite", (store) => {
        items.filter((item) => idsToTrash.has(item.id)).forEach((item) => {
            store.put({ ...item, isTrashed: true, updatedAt: Date.now() });
        });
    });
    notice = "Элемент перемещён в корзину.";
    await render();
}

async function restoreFromTrash(itemId) {
    const items = await getItems();
    const item = findItem(items, itemId);
    if (!item) return;
    const idsToRestore = await getDescendantIds(items, itemId);
    await withItemsStore("readwrite", (store) => {
        items.filter((entry) => idsToRestore.has(entry.id)).forEach((entry) => {
            store.put({ ...entry, isTrashed: false, updatedAt: Date.now() });
        });
    });
    notice = "Элемент восстановлен.";
    await render();
}

async function deletePermanently(itemId) {
    if (!window.confirm("Удалить этот элемент и его содержимое навсегда?")) return;
    const items = await getItems();
    const idsToDelete = await getDescendantIds(items, itemId);
    await withItemsStore("readwrite", (store) => {
        idsToDelete.forEach((id) => store.delete(id));
    });
    notice = "Элемент удалён навсегда.";
    await render();
}

async function downloadFile(itemId) {
    const items = await getItems();
    const item = findItem(items, itemId);
    if (!item || !item.blob) throw new Error("Файл не найден в браузерном хранилище.");

    const url = URL.createObjectURL(item.blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = item.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    await saveItem({ ...item, lastOpenedAt: Date.now() });
    await render();
}

async function handleAction(action, itemId) {
    const items = await getItems();
    const item = itemId ? findItem(items, itemId) : null;

    switch (action) {
        case "create-document":
            await openEditor("document", null, getNewParentId(), false);
            break;
        case "upload-file":
            await openEditor("upload", null, getNewParentId(), false);
            break;
        case "upload-files":
            browserFileInput.click();
            break;
        case "upload-folder":
            folderDirectoryInput.click();
            break;
        case "create-folder":
            await openEditor("folder", null, getNewParentId(), false);
            break;
        case "create-department":
            await openEditor("folder", null, null, true);
            break;
        case "open-folder":
            if (item) openFolder(item);
            break;
        case "edit-item":
            if (item) {
                const mode = item.type === "folder" ? "folder" : (item.isTextDocument ? "document" : "upload");
                await openEditor(mode, item, item.parentId, item.isDepartment);
            }
            break;
        case "move-item":
            if (item && !item.isDepartment) {
                const mode = item.type === "folder" ? "folder" : (item.isTextDocument ? "document" : "upload");
                await openEditor(mode, item, item.parentId, false, true);
            }
            break;
        case "toggle-favorite":
            if (item) {
                await saveItem({ ...item, isFavorite: !item.isFavorite, updatedAt: Date.now() });
                await render();
            }
            break;
        case "trash-item":
            if (item && !item.isDefault) await moveToTrash(item.id);
            break;
        case "restore-item":
            if (item) await restoreFromTrash(item.id);
            break;
        case "delete-item":
            if (item) await deletePermanently(item.id);
            break;
        case "download-file":
            if (item) await downloadFile(item.id);
            break;
        case "go-back": {
            const previous = folderHistory.pop();
            if (previous) {
                currentFolderId = previous.folderId;
                currentView = previous.view;
                await render();
            }
            break;
        }
        default:
            break;
    }
}

function showFatalError(error) {
    contentPanel.innerHTML = `
        <div class="error-state">
            <h1>Не удалось открыть хранилище</h1>
            <p>${escapeHtml(error.message || "Неизвестная ошибка.")}</p>
        </div>
    `;
}

// События меню и кнопок делегируются контейнерам, чтобы работать после перерисовки.
navigationItems.addEventListener("click", (event) => {
    const link = event.target.closest(".nav-item[data-view]");
    if (!link) return;
    event.preventDefault();
    openView(link.dataset.view);
});

profileLink.addEventListener("click", (event) => {
    event.preventDefault();
    openView("profile");
});

contentPanel.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const action = button.dataset.action;

    if (action === "go-back") {
        handleAction(action).catch(showFatalError);
        return;
    }

    handleAction(action, button.dataset.id).catch(showFatalError);
});

itemForm.addEventListener("submit", (event) => {
    saveFromForm(event).catch((error) => showFormError(error.message || "Не удалось сохранить изменения."));
});

itemForm.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    if (button.dataset.action === "close-dialog") {
        dialog.close();
    } else if (button.dataset.action === "add-pptx-slide") {
        const slides = readPptxSlides();
        slides.push({ title: `Слайд ${slides.length + 1}`, content: "" });
        renderPptxSlides(slides);
    } else if (button.dataset.action === "remove-pptx-slide") {
        const slides = readPptxSlides();
        if (slides.length > 1) {
            slides.splice(Number(button.dataset.index), 1);
            renderPptxSlides(slides);
        }
    }
});

documentFormatSelect.addEventListener("change", () => {
    setDocumentFormat(documentFormatSelect.value, true);
});

itemNameInput.addEventListener("input", () => {
    if (editorMode !== "document") return;
    setDocumentFormat(getDocumentFormatFromName(itemNameInput.value), false);
});

fileInput.addEventListener("change", () => {
    if (!editingId && fileInput.files[0] && !itemNameInput.value.trim()) {
        itemNameInput.value = fileInput.files[0].name;
    }
});

browserFileInput.addEventListener("change", () => {
    const files = Array.from(browserFileInput.files);
    browserFileInput.value = "";
    importFiles(files, false).catch((error) => {
        window.alert(error.message || "Не удалось загрузить файлы.");
    });
});

folderDirectoryInput.addEventListener("change", () => {
    const files = Array.from(folderDirectoryInput.files);
    folderDirectoryInput.value = "";
    importFiles(files, true).catch((error) => {
        window.alert(error.message || "Не удалось загрузить папку.");
    });
});

searchInput.addEventListener("input", () => {
    searchTerm = searchInput.value.trim().toLocaleLowerCase("ru");
    render().catch(showFatalError);
});

themeButton.addEventListener("click", () => {
    const themes = ["system", "light", "dark"];
    const nextTheme = themes[(themes.indexOf(selectedTheme) + 1) % themes.length];
    applyTheme(nextTheme);
    try {
        window.localStorage.setItem("file-assembler-theme", selectedTheme);
    } catch (error) {
        console.error("Не удалось сохранить настройку темы.", error);
        notice = "Настройка темы изменена, но не будет сохранена после перезагрузки.";
        render().catch(showFatalError);
    }
});

if (systemColorScheme) {
    const updateSystemTheme = () => {
        if (selectedTheme === "system") applyTheme("system");
    };
    if (systemColorScheme.addEventListener) {
        systemColorScheme.addEventListener("change", updateSystemTheme);
    } else {
        systemColorScheme.addListener(updateSystemTheme);
    }
}

async function startApp() {
    loadTheme();
    database = await openDatabase();
    await ensureDefaultDepartments();
    await render();
}

startApp().catch(showFatalError);
