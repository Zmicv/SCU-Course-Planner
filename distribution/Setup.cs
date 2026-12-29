using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Windows.Forms;

// No browser settings are read or changed. The user loads the unpacked extension in Edge.
internal sealed class Setup : Form
{
    private static readonly Color Navy = Color.FromArgb(22, 38, 63);
    private static readonly Color Blue = Color.FromArgb(49, 91, 232);
    private static readonly Color Canvas = Color.FromArgb(244, 246, 250);
    private static readonly Color Stroke = Color.FromArgb(224, 230, 239);
    private static readonly Color Muted = Color.FromArgb(82, 99, 124);
    private static readonly Color Teal = Color.FromArgb(0, 116, 101);
    private static readonly Color Amber = Color.FromArgb(156, 67, 26);
    private readonly string parent;
    private readonly TextBox location;
    private readonly CheckBox desktop;
    private readonly Label feedback;
    private readonly Command prepare, copy, finish;
    private readonly Marker[] steps = new Marker[3];
    private string edge, folder, shortcut;
    private bool opened;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new Setup());
    }

    internal Setup()
    {
        parent = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "ScuCoursePlanner");
        Text = Deployment.Product + " · 安装向导";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = false;
        AutoScaleMode = AutoScaleMode.None;
        AutoScroll = true;
        Font = Typeface(14, false);
        BackColor = Canvas;
        DoubleBuffered = true;

        const int width = 742, height = 556;
        var screen = Screen.PrimaryScreen.WorkingArea;
        int h = Math.Min(screen.Height - 58, height);
        ClientSize = new Size(Math.Min(width + (h < height ? SystemInformation.VerticalScrollBarWidth : 0), screen.Width - 24), h);
        AutoScrollMinSize = new Size(width, height);
        var head = new Panel { BackColor = Navy, Bounds = new Rectangle(0, 0, width, 89), TabIndex = 2 };
        Controls.Add(head);
        head.Controls.Add(new PictureBox { Bounds = new Rectangle(29, 21, 48, 48),
            Image = Icon.ToBitmap(), SizeMode = PictureBoxSizeMode.Zoom });
        Caption(head, Deployment.Product, 92, 13, 410, 36, 23, Color.White, true);
        Caption(head, "Microsoft Edge 扩展   /   v" + BuildInfo.Version + "   /   非官方工具",
            94, 49, 475, 23, 13, Color.FromArgb(193, 208, 232), false);
        new Command(head, "使用与卸载", 592, 26, 120, 37, HelpInfo);

        var card = new Sheet { Bounds = new Rectangle(24, 110, 694, 361), TabIndex = 0 };
        Controls.Add(card);
        Step(card, 1, 21, "准备扩展文件");
        Caption(card, "保存到当前用户目录，并复制下方文件夹路径。", 69, 51, 405, 24, 14, Muted, false);
        prepare = new Command(card, "准备文件并打开 Edge", 482, 26, 186, 43, Prepare);
        Divider(card, 93);

        Step(card, 2, 112, "在 Edge 中手动加载一次");
        Caption(card, "打开「开发人员模式」，点击「加载解压缩的扩展」。", 69, 145, 592, 25, 14, Muted, false);
        Caption(card, "在文件夹窗口按 Ctrl + L，粘贴路径并回车，然后点击「选择文件夹」。",
            69, 170, 592, 25, 14, Muted, false);
        var pathArea = new Panel { Bounds = new Rectangle(71, 206, 467, 38), BackColor = Canvas };
        card.Controls.Add(pathArea);
        location = new TextBox { BorderStyle = BorderStyle.None, ReadOnly = true, BackColor = Canvas,
            Font = Typeface(13, false), ForeColor = Navy, Bounds = new Rectangle(11, 9, 445, 22),
            AccessibleName = "扩展文件夹路径", Text = Path.Combine(parent, BuildInfo.Version, "extension") };
        pathArea.Controls.Add(location);
        copy = new Command(card, "复制路径", 548, 206, 120, 38, CopyPath);
        Divider(card, 265);

        Step(card, 3, 283, "看到「川大选课程序」已启用后，返回这里");
        desktop = new CheckBox { Text = "在桌面创建快捷方式", Checked = true, Cursor = Cursors.Hand,
            Bounds = new Rectangle(72, 313, 370, 29), ForeColor = Muted, UseVisualStyleBackColor = true };
        card.Controls.Add(desktop);
        finish = new Command(card, "已加载，打开程序", 482, 292, 186, 43, Finish);

        feedback = Caption(this, "安装无需管理员权限。已有旧版时，请先停止旧预约，再停用旧版扩展。",
            27, 482, 694, 28, 14, Navy, true);
        Caption(this, "安装不会登录或提交课程。请遵守学校的选课规定。", 27, 512, 690, 24, 13, Muted, false);
        Sync();
        ActiveControl = prepare;
    }

    private void Prepare()
    {
        if (folder == null)
        {
            edge = Deployment.FindEdge();
            folder = Deployment.Install(parent);
            location.Text = folder;
        }
        CopyPath();
        StartEdge("edge://extensions/");
    }

    private void CopyPath()
    {
        if (folder == null) return;
        try
        {
            Clipboard.SetText(folder);
            Feedback("路径已复制。请在 Edge 完成第 2 步，加载后回到此窗口。", Teal);
        }
        catch (System.Runtime.InteropServices.ExternalException)
        {
            location.Focus();
            location.SelectAll();
            Feedback("剪贴板暂时不可用。请选中路径按 Ctrl + C，或手动选择该文件夹。", Amber);
        }
    }

    private void Finish()
    {
        if (folder == null) return;
        if (desktop.Checked && shortcut == null)
            shortcut = Deployment.CreateShortcut(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), edge, folder);
        StartEdge(Deployment.PlannerArguments);
        opened = true;
        string origin = shortcut == null ? "已请求打开计划页。" :
            "桌面入口「" + Path.GetFileNameWithoutExtension(shortcut) + "」已就绪。";
        Feedback(origin + "若未打开，请从已加载扩展的 Edge 个人资料中点击扩展图标。", Teal);
    }

    private void StartEdge(string args)
    {
        using (var process = Process.Start(new ProcessStartInfo(edge, args) { UseShellExecute = false })) { }
    }

    private void Feedback(string message, Color color)
    {
        feedback.Text = message;
        feedback.ForeColor = color;
        feedback.Refresh();
    }

    private void Sync()
    {
        bool ready = folder != null;
        prepare.Text = ready ? "重新打开扩展管理页" : "准备文件并打开 Edge";
        prepare.Primary = !ready;
        copy.Enabled = finish.Enabled = ready;
        finish.Primary = ready;
        finish.Text = opened ? "再次打开程序" : "已加载，打开程序";
        desktop.Enabled = shortcut == null;
        int progress = opened ? 3 : ready ? 1 : 0;
        for (int i = 0; i < steps.Length; i++) steps[i].SetProgress(progress);
    }

    private void Attempt(Action action)
    {
        try { action(); }
        catch (Exception ex)
        {
            string hint = folder == null ? "请检查 Edge 和文件夹写入权限后重试。" :
                "若快捷方式创建失败，可取消勾选后重试。扩展管理地址为 edge://extensions/。";
            Feedback("操作未完成。" + hint, Amber);
            MessageBox.Show(this, ex.Message, Deployment.Product, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        finally { Sync(); }
    }

    private void HelpInfo()
    {
        MessageBox.Show(this,
            "首次安装或更新\n" +
            "请先停止旧预约并停用旧版。准备文件后，在同一 Edge 个人资料中打开 edge://extensions/，手动加载下方的 extension 文件夹。请保留该目录。\n\n" +
            "预约选课\n" +
            "用自己的账号登录教务系统，填写教学班或类别，先做「只读演练」。保存草稿不会启动任务。确认预约后保持电脑联网、唤醒且 Edge 在运行。每次预约最多自动提交一门，结果以教务系统为准。\n\n" +
            "移除\n" +
            "停止预约并关闭选课页，在扩展管理页移除「川大选课程序」，再删除本程序的桌面快捷方式和以下版本文件夹。\n" +
            Path.Combine(parent, BuildInfo.Version),
            "使用与卸载", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private static Font Typeface(int pixels, bool bold)
    {
        return new Font("Microsoft YaHei UI", pixels, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel);
    }

    private static Label Caption(Control parent, string text, int x, int y, int w, int h, int px, Color color, bool bold)
    {
        var label = new Label { Bounds = new Rectangle(x, y, w, h), ForeColor = color, Text = text, AutoEllipsis = true,
            Font = Typeface(px, bold), TextAlign = ContentAlignment.MiddleLeft, UseMnemonic = false };
        parent.Controls.Add(label);
        return label;
    }

    private void Step(Control parent, int number, int top, string title)
    {
        var marker = new Marker(number) { Location = new Point(24, top + 1) };
        steps[number - 1] = marker;
        parent.Controls.Add(marker);
        Caption(parent, title, 69, top, 407, 29, 17, Navy, true);
    }

    private static void Divider(Control parent, int top)
    {
        parent.Controls.Add(new Panel { BackColor = Stroke, Bounds = new Rectangle(70, top, 598, 1) });
    }

    private static GraphicsPath Rounded(int w, int h, int r)
    {
        var shape = new GraphicsPath();
        int d = r * 2;
        shape.AddArc(0, 0, d, d, 180, 90);
        shape.AddArc(w - d - 1, 0, d, d, 270, 90);
        shape.AddArc(w - d - 1, h - d - 1, d, d, 0, 90);
        shape.AddArc(0, h - d - 1, d, d, 90, 90);
        shape.CloseFigure();
        return shape;
    }

    private sealed class Sheet : Panel
    {
        internal Sheet() { BackColor = Color.White; DoubleBuffered = true; }
        protected override void OnPaintBackground(PaintEventArgs e)
        {
            e.Graphics.Clear(Canvas);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var shape = Rounded(Width, Height, 14))
            using (var edge = new Pen(Stroke))
            {
                e.Graphics.FillPath(Brushes.White, shape);
                e.Graphics.DrawPath(edge, shape);
            }
        }
    }

    private sealed class Marker : Control
    {
        private readonly int number;
        private int progress;
        internal Marker(int index)
        {
            number = index;
            Size = new Size(32, 32);
            Font = Typeface(15, true);
            TabStop = false;
            DoubleBuffered = true;
            AccessibleName = "第 " + number + " 步";
        }
        internal void SetProgress(int done) { progress = done; Invalidate(); }
        protected override void OnPaint(PaintEventArgs e)
        {
            bool done = number <= progress, active = number == progress + 1;
            Color background = done ? Teal : active ? Blue : Color.FromArgb(231, 237, 249);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var brush = new SolidBrush(background)) e.Graphics.FillEllipse(brush, 1, 1, 30, 30);
            if (done)
            {
                using (var pen = new Pen(Color.White, 2.2f))
                {
                    pen.StartCap = pen.EndCap = LineCap.Round;
                    e.Graphics.DrawLines(pen, new[] { new Point(10, 16), new Point(14, 20), new Point(22, 12) });
                }
            }
            else TextRenderer.DrawText(e.Graphics, number.ToString(), Font, ClientRectangle,
                active ? Color.White : Muted, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter);
        }
    }

    // Keep native keyboard, tab and accessibility behavior with custom focus and hover states.
    private sealed class Command : Button
    {
        private bool hover, primary;
        internal bool Primary { set { primary = value; Invalidate(); } }
        internal Command(Control owner, string title, int x, int y, int w, int h, Action action)
        {
            Text = title;
            Font = Typeface(14, true);
            Cursor = Cursors.Hand;
            Bounds = new Rectangle(x, y, w, h);
            FlatStyle = FlatStyle.Flat;
            DoubleBuffered = true;
            owner.Controls.Add(this);
            Click += delegate { ((Setup)FindForm()).Attempt(action); };
        }
        protected override void OnMouseEnter(EventArgs e) { base.OnMouseEnter(e); hover = true; Invalidate(); }
        protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); hover = false; Invalidate(); }
        protected override void OnPaint(PaintEventArgs e)
        {
            bool dark = Parent.BackColor == Navy;
            var g = e.Graphics;
            g.Clear(Parent.BackColor);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            Color fill = !Enabled ? Canvas : primary ? (hover ? Color.FromArgb(33, 70, 191) : Blue) :
                dark ? (hover ? Color.FromArgb(53, 73, 104) : Color.FromArgb(37, 55, 82)) :
                (hover ? Color.FromArgb(222, 230, 255) : Color.FromArgb(234, 239, 255));
            Color ink = !Enabled ? Muted : primary || dark ? Color.White : Color.FromArgb(37, 72, 188);
            using (var shape = Rounded(Width, Height, 8))
            using (var brush = new SolidBrush(fill)) g.FillPath(brush, shape);
            TextRenderer.DrawText(g, Text, Font, ClientRectangle, ink,
                TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
            if (Focused && ShowFocusCues)
                ControlPaint.DrawFocusRectangle(g, new Rectangle(4, 4, Width - 8, Height - 8), ink, fill);
        }
    }
}
