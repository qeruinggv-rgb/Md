import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';

export interface AndroidProjectFiles {
  [relativePath: string]: string;
}

export interface GeneratedAppMeta {
  slug: string;
  appName: string;
  packageName: string;
  description: string;
  ownerKey: string;
  createdAt: string;
  apkStatus: 'not_built' | 'building' | 'ready' | 'failed';
  apkFilename?: string;
  apkSizeBytes?: number;
  buildRunUrl?: string;
  buildError?: string;
  sourceFilesCount: number;
  isNativeKotlin: boolean;
}

const REPO_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_SLUG_REGEX = /^[a-z0-9-]+$/;
const MAX_APK_BYTES = 50 * 1024 * 1024;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function escapeKotlinString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\r?\n/g, ' ');
}

export function buildSafePackageName(slug: string): string {
  const clean = slug
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 24);
  const suffix = clean && /^[a-z]/.test(clean) ? clean : `app${clean || 'x'}`;
  return `com.mdcyber.${suffix}`;
}

export function normalizeGitHubRepo(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
}

export function getGitHubApkConfig(): { token: string; repo: string } | null {
  const token = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
  const repo = normalizeGitHubRepo(process.env.GITHUB_APK_REPO || process.env.GITHUB_REPO || '');
  if (!token || !repo || !REPO_REGEX.test(repo)) return null;
  return { token, repo };
}

export function isValidSlug(slug: string): boolean {
  return SAFE_SLUG_REGEX.test(slug) && slug.length > 0 && slug.length <= 64;
}

function normalizeNativeKotlin(rawCode: string, packageName: string): string {
  const cleaned = rawCode
    .replace(/^```(?:kotlin|kt)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  if (!cleaned || !cleaned.includes('class MainActivity')) {
    return `package ${packageName}

import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val titleText = findViewById<TextView>(R.id.tv_title)
        val inputText = findViewById<EditText>(R.id.et_input)
        val actionBtn = findViewById<Button>(R.id.btn_action)
        val outputText = findViewById<TextView>(R.id.tv_output)

        actionBtn.setOnClickListener {
            val value = inputText.text.toString().trim()
            if (value.isNotEmpty()) {
                outputText.text = value
                inputText.text.clear()
            } else {
                outputText.text = titleText.text
            }
        }
    }
}
`;
  }

  // Enforce exact generated package header so Gradle compiles cleanly
  if (/^\s*package\s+[\w.]+/m.test(cleaned)) {
    return cleaned.replace(/^\s*package\s+[\w.]+/m, `package ${packageName}`);
  }
  return `package ${packageName}\n\n${cleaned}`;
}

function normalizeNativeLayoutXml(rawXml: string, appNameSafe: string): string {
  const cleaned = rawXml
    .replace(/^```(?:xml)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();

  if (
    cleaned &&
    cleaned.includes('xmlns:android="http://schemas.android.com/apk/res/android"') &&
    !/webview/i.test(cleaned)
  ) {
    return cleaned.startsWith('<?xml')
      ? cleaned
      : `<?xml version="1.0" encoding="utf-8"?>\n${cleaned}`;
  }

  return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="#090E17"
    android:orientation="vertical"
    android:padding="24dp">

    <TextView
        android:id="@+id/tv_title"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:text="${escapeXml(appNameSafe)}"
        android:textColor="#FFFFFF"
        android:textSize="22sp"
        android:textStyle="bold" />

    <EditText
        android:id="@+id/et_input"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="20dp"
        android:background="#111827"
        android:hint="اكتب هنا..."
        android:padding="14dp"
        android:textColor="#F1F5F9"
        android:textColorHint="#64748B" />

    <Button
        android:id="@+id/btn_action"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="14dp"
        android:backgroundTint="#2563EB"
        android:padding="12dp"
        android:text="تنفيذ"
        android:textColor="#FFFFFF" />

    <TextView
        android:id="@+id/tv_output"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="20dp"
        android:textColor="#CBD5E1"
        android:textSize="16sp" />

</LinearLayout>
`;
}

export function createNativeAndroidProjectFiles(params: {
  slug: string;
  appName: string;
  description: string;
  mainActivityKt: string;
  activityMainXml: string;
  extraColorsXml?: string;
  needsInternet?: boolean;
}): { packageName: string; files: AndroidProjectFiles } {
  const appNameSafe = params.appName.trim().slice(0, 48) || 'Md cyber App';
  const packageName = buildSafePackageName(params.slug);
  const packagePath = packageName.replace(/\./g, '/');
  const artifactName = `mdcyber-${params.slug}-apk`;

  const mainActivityKt = normalizeNativeKotlin(params.mainActivityKt, packageName);
  const activityMainXml = normalizeNativeLayoutXml(params.activityMainXml, appNameSafe);

  const settingsGradle = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "${escapeKotlinString(appNameSafe)}"
include(":app")
`;

  const rootBuildGradle = `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}
`;

  const gradleProperties = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
android.nonTransitiveRClass=true
kotlin.code.style=official
`;

  const appBuildGradle = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "${packageName}"
    compileSdk = 34

    defaultConfig {
        applicationId = "${packageName}"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
        debug {
            isDebuggable = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.constraintlayout:constraintlayout:2.1.4")
}
`;

  const permissionsBlock = params.needsInternet
    ? '    <uses-permission android:name="android.permission.INTERNET" />\n'
    : '';

  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
${permissionsBlock}
    <application
        android:allowBackup="true"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.MdCyberApp"
        android:usesCleartextTraffic="false">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;

  const stringsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${escapeXml(appNameSafe)}</string>
</resources>
`;

  const colorsXml =
    params.extraColorsXml && params.extraColorsXml.includes('<resources>')
      ? params.extraColorsXml
      : `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="bg_primary">#090E17</color>
    <color name="surface_card">#111827</color>
    <color name="accent_blue">#2563EB</color>
    <color name="text_primary">#F8FAFC</color>
    <color name="text_secondary">#94A3B8</color>
</resources>
`;

  const themesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.MdCyberApp" parent="Theme.MaterialComponents.DayNight.NoActionBar">
        <item name="colorPrimary">@color/accent_blue</item>
        <item name="android:statusBarColor">@color/bg_primary</item>
        <item name="android:navigationBarColor">@color/bg_primary</item>
        <item name="android:windowBackground">@color/bg_primary</item>
    </style>
</resources>
`;

  const workflowYaml = `name: Build Native Android APK

on:
  push:
    branches: ["main", "master"]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout source
        uses: actions/checkout@v4

      - name: Setup Java 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: "17"

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3
        with:
          packages: "platform-tools platforms;android-34 build-tools;34.0.0"

      - name: Setup Gradle 8.7
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: "8.7"

      - name: Compile native APK
        run: gradle --no-daemon assembleDebug

      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: ${artifactName}
          path: app/build/outputs/apk/debug/app-debug.apk
          if-no-files-found: error
          retention-days: 14
`;

  const readmeMd = `# ${appNameSafe} (Native Android Kotlin APK)

${params.description}

## مواصفات التطبيق الأصلي (بدون WebView / بدون HTML)
- **نوع التطبيق:** Android Native (Kotlin + AndroidX + Material Components + XML Layouts)
- **Package Name:** \`${packageName}\`
- **Compile SDK:** 34 · **Min SDK:** 24
- **البناء التلقائي:** Gradle 8.7 عبر \`.github/workflows/build-apk.yml\` لإنتاج ملف \`app-debug.apk\` حقيقي قابل للتثبيت على أندرويد.
`;

  const files: AndroidProjectFiles = {
    [`app/src/main/java/${packagePath}/MainActivity.kt`]: mainActivityKt,
    'app/src/main/res/layout/activity_main.xml': activityMainXml,
    'app/src/main/AndroidManifest.xml': manifestXml,
    'app/src/main/res/values/strings.xml': stringsXml,
    'app/src/main/res/values/colors.xml': colorsXml,
    'app/src/main/res/values/themes.xml': themesXml,
    'app/build.gradle.kts': appBuildGradle,
    'build.gradle.kts': rootBuildGradle,
    'settings.gradle.kts': settingsGradle,
    'gradle.properties': gradleProperties,
    '.github/workflows/build-apk.yml': workflowYaml,
    'README.md': readmeMd,
  };

  return { packageName, files };
}

async function githubRequest<T>(
  token: string,
  endpoint: string,
  options?: { method?: string; body?: unknown; timeoutMs?: number }
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 20000);
  try {
    const res = await fetch(`https://api.github.com${endpoint}`, {
      method: options?.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'md-cyber-studio-apk-builder',
        ...(options?.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options?.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return { ok: false, status: res.status, error: txt.slice(0, 300) };
    }
    const data = (await res.json()) as T;
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'GitHub request failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function pushAndCompileApkOnGitHub(params: {
  slug: string;
  appName: string;
  files: AndroidProjectFiles;
  outputApkPath: string;
  onStatus?: (message: string) => Promise<void>;
}): Promise<{
  ok: boolean;
  apkPath?: string;
  apkSizeBytes?: number;
  runUrl?: string;
  error?: string;
}> {
  const cfg = getGitHubApkConfig();
  if (!cfg) {
    return { ok: false, error: 'GITHUB_NOT_CONFIGURED' };
  }
  const { token, repo } = cfg;
  const artifactName = `mdcyber-${params.slug}-apk`;

  const repoInfo = await githubRequest<{ default_branch: string }>(token, `/repos/${repo}`);
  if (!repoInfo.ok || !repoInfo.data) {
    return {
      ok: false,
      error: `تعذّر الوصول إلى مستودع GitHub (${repoInfo.status}). تحقق من GITHUB_TOKEN وGITHUB_APK_REPO.`,
    };
  }

  const branch = repoInfo.data.default_branch || 'main';
  const refRes = await githubRequest<{ object: { sha: string } }>(
    token,
    `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`
  );

  let commitSha = '';
  const commitMessage = `Build Native APK ${params.slug}: ${params.appName.slice(0, 50)}`;

  if (refRes.ok && refRes.data?.object?.sha) {
    const baseCommitSha = refRes.data.object.sha;
    const treeEntries = Object.entries(params.files).map(([filePath, content]) => ({
      path: filePath,
      mode: '100644' as const,
      type: 'blob' as const,
      content,
    }));

    const treeRes = await githubRequest<{ sha: string }>(token, `/repos/${repo}/git/trees`, {
      method: 'POST',
      body: { tree: treeEntries },
    });
    if (!treeRes.ok || !treeRes.data?.sha) {
      return {
        ok: false,
        error: `تعذّر رفع ملفات Kotlin إلى GitHub (${treeRes.status}).`,
      };
    }

    const commitRes = await githubRequest<{ sha: string }>(token, `/repos/${repo}/git/commits`, {
      method: 'POST',
      body: {
        message: commitMessage,
        tree: treeRes.data.sha,
        parents: [baseCommitSha],
      },
    });
    if (!commitRes.ok || !commitRes.data?.sha) {
      return {
        ok: false,
        error: `تعذّر إنشاء Commit لبناء APK (${commitRes.status}).`,
      };
    }

    const updateRef = await githubRequest(
      token,
      `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
      {
        method: 'PATCH',
        body: { sha: commitRes.data.sha, force: true },
      }
    );
    if (!updateRef.ok) {
      return {
        ok: false,
        error: `تعذّر تحديث الفرع ${branch} على GitHub (${updateRef.status}).`,
      };
    }
    commitSha = commitRes.data.sha;
  } else {
    const entries = Object.entries(params.files);
    for (let i = 0; i < entries.length; i++) {
      const [filePath, content] = entries[i];
      const isLast = i === entries.length - 1;
      const encodedPath = filePath
        .split('/')
        .map((segment) => encodeURIComponent(segment))
        .join('/');
      const putRes = await githubRequest<{ commit?: { sha?: string } }>(
        token,
        `/repos/${repo}/contents/${encodedPath}`,
        {
          method: 'PUT',
          body: {
            message: isLast ? commitMessage : `${commitMessage} [skip ci]`,
            content: Buffer.from(content, 'utf8').toString('base64'),
            branch,
          },
        }
      );
      if (!putRes.ok) {
        return {
          ok: false,
          error: `تعذّر تهيئة الملف ${filePath} في المستودع الفارغ (${putRes.status}).`,
        };
      }
      if (putRes.data?.commit?.sha) {
        commitSha = putRes.data.commit.sha;
      }
    }
  }

  if (params.onStatus) {
    await params.onStatus(
      'تم رفع كود Kotlin الأصلي إلى GitHub Actions وجاري تجميع ملف .apk الحقيقي (Android SDK + Gradle)...'
    );
  }

  let runId = 0;
  let runUrl = '';
  const deadline = Date.now() + 5 * 60 * 1000;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 9000));
    const runsRes = await githubRequest<{
      workflow_runs?: Array<{
        id: number;
        head_sha: string;
        status: string;
        conclusion: string | null;
        html_url: string;
      }>;
    }>(token, `/repos/${repo}/actions/runs?per_page=10`);

    if (!runsRes.ok || !runsRes.data?.workflow_runs) continue;
    const match =
      runsRes.data.workflow_runs.find((r) => commitSha && r.head_sha === commitSha) ||
      runsRes.data.workflow_runs.find((r) => runId && r.id === runId);
    if (!match) continue;

    runId = match.id;
    runUrl = match.html_url;

    if (match.status === 'completed') {
      if (match.conclusion !== 'success') {
        return {
          ok: false,
          runUrl,
          error: `فشل تجميع APK في GitHub Actions (${match.conclusion || 'failed'}).`,
        };
      }
      break;
    }
  }

  if (!runId) {
    return {
      ok: false,
      error: 'انتهت مهلة انتظار بدء تجميع GitHub Actions. تأكد من تفعيل Actions في إعدادات المستودع.',
    };
  }

  const artifactsRes = await githubRequest<{
    artifacts?: Array<{ id: number; name: string; archive_download_url: string }>;
  }>(token, `/repos/${repo}/actions/runs/${runId}/artifacts`);

  const targetArtifact =
    artifactsRes.data?.artifacts?.find((a) => a.name === artifactName) ||
    artifactsRes.data?.artifacts?.[0];

  if (!targetArtifact) {
    return {
      ok: false,
      runUrl,
      error: 'اكتمل البناء لكن لم يتم العثور على مخرج ملف APK.',
    };
  }

  const controller = new AbortController();
  const dlTimer = setTimeout(() => controller.abort(), 45000);
  const tmpZipPath = path.join(
    os.tmpdir(),
    `mdcyber-artifact-${crypto.randomBytes(8).toString('hex')}.zip`
  );

  try {
    const dlRes = await fetch(targetArtifact.archive_download_url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'md-cyber-studio-apk-builder',
      },
      signal: controller.signal,
    });
    if (!dlRes.ok) {
      return { ok: false, runUrl, error: `تعذّر تنزيل ملف APK المجمّع (${dlRes.status}).` };
    }
    const zipBuf = Buffer.from(await dlRes.arrayBuffer());
    if (zipBuf.length > MAX_APK_BYTES) {
      return { ok: false, runUrl, error: 'حجم حزمة البناء أكبر من الحد المسموح (50MB).' };
    }
    fs.writeFileSync(tmpZipPath, zipBuf);

    // Safe unzip entry listing and extraction with no shell interpolation
    const listing = execFileSync('unzip', ['-Z1', tmpZipPath], {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
    });
    const apkEntry = listing
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(
        (line) =>
          line.toLowerCase().endsWith('.apk') &&
          !line.includes('..') &&
          !line.startsWith('/') &&
          !line.includes('\\')
      );

    if (!apkEntry) {
      return { ok: false, runUrl, error: 'لم يحتوي الأرشيف الناتج من GitHub على ملف .apk صالح.' };
    }

    const apkBuf = execFileSync('unzip', ['-p', tmpZipPath, apkEntry], {
      maxBuffer: MAX_APK_BYTES,
    });

    if (
      apkBuf.length < 10240 ||
      apkBuf[0] !== 0x50 ||
      apkBuf[1] !== 0x4b ||
      apkBuf[2] !== 0x03 ||
      apkBuf[3] !== 0x04
    ) {
      return { ok: false, runUrl, error: 'ملف APK المستخرج غير مكتمل أو تالف.' };
    }

    fs.mkdirSync(path.dirname(params.outputApkPath), { recursive: true });
    fs.writeFileSync(params.outputApkPath, apkBuf);

    return {
      ok: true,
      apkPath: params.outputApkPath,
      apkSizeBytes: apkBuf.length,
      runUrl,
    };
  } catch (err) {
    return {
      ok: false,
      runUrl,
      error: err instanceof Error ? err.message : 'تعذّر استخراج ملف APK الحقيقي.',
    };
  } finally {
    clearTimeout(dlTimer);
    if (fs.existsSync(tmpZipPath)) {
      try {
        fs.unlinkSync(tmpZipPath);
      } catch {
        // Ignore temp cleanup errors
      }
    }
  }
}
