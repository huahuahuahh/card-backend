const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const app = express();
const port = process.env.PORT || 3000;

// ==================== 跨域配置（后续替换为你的Gitee Pages域名） ====================
app.use((req, res, next) => {
    const allowOrigin = "替换为你的Gitee Pages完整域名";
    res.header("Access-Control-Allow-Origin", allowOrigin);
    res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") return res.sendStatus(200);
    next();
});

app.use(express.json());

// ==================== 目录初始化 ====================
const dataDir = path.join(__dirname, 'data');
const userFile = path.join(dataDir, 'users.json');
const tokenFile = path.join(dataDir, 'tokens.json');
const avatarDir = path.join(__dirname, 'uploads');
const resumeDir = path.join(__dirname, 'resume_files');

function initDir() {
    [dataDir, avatarDir, resumeDir].forEach(dir => {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    });
    if (!fs.existsSync(userFile)) fs.writeFileSync(userFile, JSON.stringify({}, null, 2));
    if (!fs.existsSync(tokenFile)) fs.writeFileSync(tokenFile, JSON.stringify({}, null, 2));
}
initDir();

// 读写JSON工具
function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
}
function writeJson(file, data) {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
}

// 生成随机Token（分享密钥）
function createToken() {
    return crypto.randomBytes(16).toString('hex');
}

// ==================== 文件上传配置 ====================
const avatarStorage = multer.diskStorage({
    destination: avatarDir,
    filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname)
});
const resumeStorage = multer.diskStorage({
    destination: resumeDir,
    filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname)
});

// 头像：仅图片，最大5MB
const uploadAvatar = multer({
    storage: avatarStorage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        file.mimetype.startsWith('image/') ? cb(null, true) : cb(new Error('仅支持图片'));
    }
});

// 简历：仅Word/PPT，最大10MB
const uploadResume = multer({
    storage: resumeStorage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowType = [
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-powerpoint',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation'
        ];
        allowType.includes(file.mimetype) ? cb(null, true) : cb(new Error('仅支持Word/PPT'));
    }
});

// 静态资源托管
app.use('/uploads', express.static(avatarDir));
app.use('/resume_files', express.static(resumeDir));

// 接口：上传头像
app.post('/api/uploadAvatar', uploadAvatar.single('avatarFile'), (req, res) => {
    if (!req.file) return res.json({ code: 400, msg: "图片上传失败" });
    const url = `${req.protocol}://${req.hostname}/uploads/${req.file.filename}`;
    res.json({ code: 200, msg: "上传成功", avatarUrl: url });
});

// 接口：上传简历文件
app.post('/api/uploadResume', uploadResume.single('resumeFile'), (req, res) => {
    if (!req.file) return res.json({ code: "400", msg: "文件上传失败" });
    const url = `${req.protocol}://${req.hostname}/resume_files/${req.file.filename}`;
    res.json({ code: 200, msg: "上传成功", resumeUrl: url });
});

// 接口：登录/注册
app.post('/api/login', (req, res) => {
    const { username, pwd } = req.body;
    const users = readJson(userFile);
    if (!username || !pwd) return res.json({ code: 400, msg: "用户名密码不能为空" });
    if (!users[username]) {
        users[username] = {
            pwd,
            cardData: {
                baseInfo: {
                    avatar: "", avatarShow: true,
                    nickname: "", nicknameShow: true,
                    job: "", jobShow: true,
                    intro: "", introShow: true,
                    email: "", emailShow: true,
                    phone: "", phoneShow: true,
                    wechat: "", wechatShow: true,
                    education: "", educationShow: true,
                    company: "", companyShow: true,
                    address: "", addressShow: true
                },
                skills: [],
                skillsShow: true,
                resumeText: "",
                resumeFileUrl: "",
                resumeShow: true,
                portfolio: [],
                portfolioShow: true
            }
        };
        writeJson(userFile, users);
        return res.json({ code: 200, msg: "注册成功", isNew: true });
    }
    if (users[username].pwd !== pwd) return res.json({ code: 401, msg: "密码错误" });
    res.json({ code: 200, msg: "登录成功", isNew: false, data: users[username].cardData });
});

// 接口：保存名片（自动刷新Token，旧链接失效）
app.post('/api/saveCard', (req, res) => {
    const { username, cardData } = req.body;
    const users = readJson(userFile);
    const tokens = readJson(tokenFile);
    if (!users[username]) return res.json({ code: 404, msg: "用户不存在" });
    users[username].cardData = cardData;
    writeJson(userFile, users);
    const newToken = createToken();
    tokens[username] = newToken;
    writeJson(tokenFile, tokens);
    res.json({ code: 200, msg: "保存成功，旧链接已失效", token: newToken });
});

// 接口：手动生成分享链接&Token
app.post('/api/generateToken', (req, res) => {
    const { username } = req.body;
    const tokens = readJson(tokenFile);
    const users = readJson(userFile);
    if (!users[username]) return res.json({ code: 404, msg: "用户不存在" });
    const newToken = createToken();
    tokens[username] = newToken;
    writeJson(tokenFile, tokens);
    const shareUrl = `${req.protocol}://${req.hostname}/visit?token=${newToken}`;
    res.json({ code: 200, shareUrl });
});

// 接口：访客通过Token拉取名片
app.get('/api/getCardByToken', (req, res) => {
    const { token } = req.query;
    const tokens = readJson(tokenFile);
    const users = readJson(userFile);
    let targetUser = null;
    for (const name in tokens) if (tokens[name] === token) targetUser = name;
    if (!targetUser) return res.json({ code: 403, msg: "链接已失效" });
    res.json({ code: 200, data: users[targetUser].cardData });
});

// 保活健康检测接口
app.get('/health', (req, res) => res.send("ok"));
app.get('/visit', (req, res) => res.redirect("/"));

// 启动服务
app.listen(port, () => console.log(`后端运行成功，端口：${port}`));