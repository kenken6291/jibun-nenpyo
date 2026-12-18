/**
 * 人生の棚卸し年表（jibun-nenpyo）バックエンド
 * -----------------------------------------------------------
 * 構成: Google Apps Script (Web App) + Google スプレッドシート
 * フロント: GitHub Pages（jibun-nenpyo）から fetch で呼び出す
 *
 * v2: 認証機能に加え、年表データ（出来事・プロフィール）を
 *     スプレッドシート側に保存するCRUD機能を追加。
 * v4: 指定した登録会員だけに年表を閲覧させる「限定共有」機能を追加。
 *     閲覧者ごとに見せる項目（名前・年齢・月・メモ・写真・動画・URL・PDF）と
 *     カテゴリーを指定可能。設定は Shares シートに保存（初回利用時に自動作成）。
 * v4.1: GAS URLをフロントのconfig.jsへ分離、getVersion（バージョン情報）を追加。
 * v4.2: 出来事にホームページURL（最大5件）とPDFファイル（最大5件）を登録可能に。
 * v4.2.1: PDFの上限を1件10MBに拡大。
 *       Entriesシート12列目 attachmentsJson に保存（列見出しは自動追加）。PDFはDriveに保存。
 * v4.4: 共有の「公開／非公開」切り替えと一覧管理を追加。
 *       閲覧者ごとに enabled（公開中かどうか）・group（家族/友人/その他）・
 *       lastViewedAt（最終閲覧日時）を Shares シート8〜10列目に保存（列見出しは自動追加）。
 *       非公開にした閲覧者には年表が一覧にも表示されず、閲覧もできない（設定は残る）。
 *       setShareEnabled で1人／グループ／全員の公開状態を即時に切り替えられる。
 * v4.5: 新しく追加した閲覧者はデフォルト「非公開」（v4.3以前の既存行は公開扱いのまま）。
 *       getShareSettings が shareLinkId を返し、LINE等で送る閲覧用リンク（?view=ID）を作れる。
 * v4.6: 1つの出来事に写真を複数枚（最大20枚）登録可能に。写真はGoogleドライブに保存し、
 *       一覧は attachmentsJson の photos 配列に保存（列の追加は不要）。
 *       photoUrl 列には1枚目（表紙）のURLを入れるので、旧バージョンの画面とも互換。
 *       写真が1枚だけの旧データは、読み込み時に photos=[photoUrl] として返す。
 * v4.8: Googleドライブの写真を取り込めるように（写真1枚のリンク／フォルダーのリンク）。
 *       listDriveImages でフォルダー内の画像一覧（サブフォルダーも可）を返し、
 *       importDrivePhotos で選ばれた画像を縮小コピーして会員の写真フォルダーへ保存する。
 *       取り込めるのは共有設定が「リンクを知っている全員」になっている写真・フォルダーのみ。
 *       ※ UrlFetchApp を新たに使うため、更新後に一度エディタで関数を実行して権限を承認すること。
 * v4.12: ログイン中にアカウントメニューからパスワードを変更できるように（updatePassword）。
 *       sessionToken で本人確認＋現在のパスワードを確認して変更。変更後は他の端末のログインを解除し、
 *       登録メールアドレスへ「パスワード変更のお知らせ」を送信。シートの列の追加は不要。
 * v4.10: 年表全体の写真スライドショー（枚数・期間・古い順/新しい順/ランダム・速度3段階）。画面側のみの変更。
 * v4.9.2: Googleドライブの曲が再生できない不具合を修正。ブラウザはドライブのダウンロード用リンクを
 *         直接再生できないことがあるため、getAudio で曲データを返し、画面側で再生する方式に変更。
 * v4.9.1: BGMに作曲した曲などの音声ファイルを複数まとめて登録可能に。
 *         ・Googleドライブのフォルダーのリンクから一括登録（listDriveImages に mediaType='audio'）
 *         ・パソコン／スマホのファイル（フォルダーごと選択も可）をアップロード（uploadAudio、1曲15MBまで）
 *           保存先: jibun-nenpyo-audio/{メールアドレス}/。BGMの登録上限を50曲に拡大。
 * v4.9: BGM（バックミュージック）機能。曲リスト（YouTube / YouTube Music の曲・再生リスト、
 *       音声ファイルURL）と再生設定を Users シートの profileJson 内 bgm に保存（列の追加は不要）。
 *       bgm.share=true のとき、限定共有の閲覧者にも getSharedTimeline で bgm を返す。
 *       あわせて、プロフィールの誕生日（日）が保存されていなかった不具合を修正。
 * v4.8.2: ドライブ取り込みで「開けませんでした」と誤判定される不具合を修正。
 *         会員のファイルは共有設定を読めない（閲覧者の立場では読めない）ことがあるため、
 *         「管理者以外のファイルで開ける＝共有済み」と判定。管理者自身のファイルのみ共有設定を確認。
 *         resourcekey付きの古い共有リンクにも対応。
 * v4.8.1: 編集画面で任意の写真を「表紙にする」で表紙に指定可能に（photos配列の先頭へ移動。サーバー処理の変更なし）。
 *
 * ■ 初回セットアップ手順
 * 1. 新しいGoogleスプレッドシートを作成する
 * 2. 拡張機能 → Apps Script を開き、このファイルの内容を貼り付ける
 * 3. スクリプトエディタで setupSheets 関数を選択して実行する
 *    （Users / Sessions / ConsentLog / Entries の4シートと見出し行が自動作成されます）
 *    ※ 既にv1で運用中の場合も、setupSheetsを再実行すればEntriesシートと
 *      UsersシートのprofileJson列が不足分だけ追加されます（既存データは消えません）
 * 4. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
 *      - 実行するユーザー: 自分
 *      - アクセスできるユーザー: 全員
 * 5. 発行されたウェブアプリURLを、フロント側 src/utils/api.js の
 *    GAS_API_URL に設定する
 * 6. このスクリプトの「プロジェクトの設定」→「スクリプト プロパティ」に
 *    以下を追加する（任意だが推奨）
 *      SENDER_NAME : 送信者表示名（例: 人生の棚卸し年表）
 *
 * ■ コード変更時の注意
 * コードを書き換えただけでは既存のデプロイには反映されません。
 * 「デプロイ」→「デプロイを管理」→ 鉛筆アイコン→ バージョン「新バージョン」で
 * 再デプロイしてください。
 * -----------------------------------------------------------
 */

// ==========================================================
// 設定
// ==========================================================
// サーバー（GAS）のバージョン。フロント側 src/config.js の APP_VERSION と揃える。
// 画面のバージョン情報で両者が違うと「再デプロイ忘れ」の警告が出ます。
const APP_VERSION = '4.12.0';
const APP_UPDATED = '2026-12-19';

const SHEET_USERS = 'Users';
const SHEET_SESSIONS = 'Sessions';
const SHEET_CONSENT = 'ConsentLog';
const SHEET_ENTRIES = 'Entries';
const SHEET_SHARES = 'Shares';

const SESSION_TTL_DAYS = 30;
const TEMP_PASSWORD_LENGTH = 10;
const MAX_LOGIN_FAILS = 5;
const LOGIN_FAIL_LOCK_MINUTES = 15;
const TERMS_VERSION = '2026-07-08'; // 規約文言を改訂したら日付を更新すること

// Users シートの列番号（1始まり）
const USERS_COL = {
  email: 1,
  nickname: 2,
  fullName: 3,
  passwordHash: 4,
  salt: 5,
  mustChangePassword: 6,
  createdAt: 7,
  updatedAt: 8,
  profileJson: 9,
};

// Entries シートの列番号（1始まり）
const ENTRIES_COL = {
  id: 1,
  email: 2,
  year: 3,
  month: 4,
  title: 5,
  category: 6,
  memo: 7,
  videoUrl: 8,
  createdAt: 9,
  updatedAt: 10,
  photoUrl: 11,
  attachmentsJson: 12,
};

// Shares シートの列番号（1始まり）
const SHARES_COL = {
  ownerEmail: 1,
  viewerEmail: 2,
  label: 3,
  fieldsJson: 4,
  categoriesJson: 5,
  createdAt: 6,
  updatedAt: 7,
  enabled: 8,       // v4.4: 公開中=TRUE / 非公開=FALSE（空欄は旧データなので公開扱い）
  group: 9,         // v4.4: family / friend / other
  lastViewedAt: 10, // v4.4: 閲覧者が最後に年表を開いた日時
};
const SHARES_HEADERS = ['ownerEmail', 'viewerEmail', 'label', 'fieldsJson', 'categoriesJson', 'createdAt', 'updatedAt', 'enabled', 'group', 'lastViewedAt'];
const SHARE_GROUP_KEYS = ['family', 'friend', 'other'];
const SHARE_VIEW_LOG_INTERVAL_MS = 30 * 60 * 1000; // 最終閲覧日時の書き込みは30分に1回まで
const SHARE_MAX_VIEWERS = 30;
const SHARE_FIELD_KEYS = ['name', 'birthday', 'age', 'month', 'memo', 'photo', 'video', 'link', 'pdf'];
const SHARE_CATEGORY_KEYS = ['work', 'family', 'hobby', 'general'];

const PHOTO_DRIVE_FOLDER_NAME = 'jibun-nenpyo-photos';
const MAX_PHOTO_BASE64_CHARS = 7000000; // 概ね5MB程度のBase64上限（GASのdoPost実質上限に対する安全マージン）
const FILE_DRIVE_FOLDER_NAME = 'jibun-nenpyo-files';
const MAX_PDF_BYTES = 10 * 1024 * 1024;  // PDFは1件10MBまで
const MAX_FILE_BASE64_CHARS = 14000000; // 10MBをBase64化すると約13.4M文字になるため少し余裕を持たせる
const MAX_LINKS_PER_ENTRY = 5;
const MAX_FILES_PER_ENTRY = 5;
const MAX_PHOTOS_PER_ENTRY = 20; // v4.6: 1つの出来事に登録できる写真の枚数
const BGM_MAX_TRACKS = 50;       // v4.9: BGMに登録できる曲数（v4.9.1で30→50）
const AUDIO_DRIVE_FOLDER_NAME = 'jibun-nenpyo-audio'; // v4.9.1: アップロードした曲の保存先
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;            // 曲ファイルは1件15MBまで
const MAX_AUDIO_BASE64_CHARS = 20500000;             // 15MBをBase64化すると約20M文字
const MAX_AUDIO_STREAM_BYTES = 30 * 1024 * 1024;     // v4.9.2: getAudioで返せる曲の上限（ドライブのフォルダーから登録した曲用）

// v4.8: Googleドライブからの写真取り込み
const DRIVE_IMPORT_MAX_LIST = 300;                    // フォルダー読み込み時に一覧へ出す最大枚数
const DRIVE_IMPORT_MAX_SUBFOLDER_DEPTH = 3;           // サブフォルダーをたどる深さ
const DRIVE_IMPORT_MAX_PER_CALL = 5;                  // 1回の取り込みで処理する枚数（タイムアウト防止）
const DRIVE_IMPORT_MAX_ORIGINAL_BYTES = 10 * 1024 * 1024; // 縮小版が取れない時に元画像をそのまま使う上限
const DRIVE_IMPORT_THUMB_SIZE = 'w1600-h1600';        // 縮小サイズ（長辺1600px。アップロード時と同じ）

// ==========================================================
// エントリーポイント
// ==========================================================
function doPost(e) {
  let body = {};
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonResponse({ success: false, error: 'リクエストの形式が不正です' });
  }

  const action = body.action;
  try {
    switch (action) {
      case 'getVersion':
        return jsonResponse({ success: true, version: APP_VERSION, updated: APP_UPDATED });
      case 'register':
        return jsonResponse(handleRegister(body));
      case 'login':
        return jsonResponse(handleLogin(body));
      case 'changePassword':
        return jsonResponse(handleChangePassword(body));
      case 'updatePassword':
        return jsonResponse(handleUpdatePassword(body));
      case 'forgotPassword':
        return jsonResponse(handleForgotPassword(body));
      case 'validateSession':
        return jsonResponse(handleValidateSession(body));
      case 'updateNickname':
        return jsonResponse(handleUpdateNickname(body));
      case 'logout':
        return jsonResponse(handleLogout(body));
      case 'getData':
        return jsonResponse(handleGetData(body));
      case 'updateProfile':
        return jsonResponse(handleUpdateProfile(body));
      case 'addEntry':
        return jsonResponse(handleAddEntry(body));
      case 'updateEntry':
        return jsonResponse(handleUpdateEntry(body));
      case 'deleteEntry':
        return jsonResponse(handleDeleteEntry(body));
      case 'uploadPhoto':
        return jsonResponse(handleUploadPhoto(body));
      case 'uploadFile':
        return jsonResponse(handleUploadFile(body));
      case 'listDriveImages':
        return jsonResponse(handleListDriveImages(body));
      case 'importDrivePhotos':
        return jsonResponse(handleImportDrivePhotos(body));
      case 'uploadAudio':
        return jsonResponse(handleUploadAudio(body));
      case 'getAudio':
        return jsonResponse(handleGetAudio(body));
      case 'getShareSettings':
        return jsonResponse(handleGetShareSettings(body));
      case 'saveShareSettings':
        return jsonResponse(handleSaveShareSettings(body));
      case 'setShareEnabled':
        return jsonResponse(handleSetShareEnabled(body));
      case 'listSharedWithMe':
        return jsonResponse(handleListSharedWithMe(body));
      case 'getSharedTimeline':
        return jsonResponse(handleGetSharedTimeline(body));
      default:
        return jsonResponse({ success: false, error: '不明な操作です' });
    }
  } catch (err) {
    // 予期しないエラーの詳細は返さない（情報漏えい防止）
    console.error(err);
    return jsonResponse({ success: false, error: 'サーバーエラーが発生しました。時間をおいて再度お試しください。' });
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ==========================================================
// 認証アクション
// ==========================================================

function handleRegister(body) {
  const email = normalizeEmail(body.email);
  const nickname = (body.nickname || '').trim();
  const fullName = (body.fullName || '').trim();

  if (!isValidEmail(email)) return { success: false, error: 'メールアドレスの形式が正しくありません' };
  if (!nickname) return { success: false, error: 'ニックネームを入力してください' };
  if (!fullName) return { success: false, error: '氏名を入力してください' };
  if (nickname.length > 30) return { success: false, error: 'ニックネームは30文字以内で入力してください' };
  if (fullName.length > 50) return { success: false, error: '氏名は50文字以内で入力してください' };

  const sheet = getSheet(SHEET_USERS);
  if (findUserRow(sheet, email) !== -1) {
    // アカウント存在の有無を推測されないよう、成功時と同じレスポンス文言にする
    return { success: true, message: 'ご登録のメールアドレス宛に案内をお送りしました。メールをご確認ください。' };
  }

  const tempPassword = generateTempPassword();
  const salt = Utilities.getUuid();
  const hash = hashPassword(tempPassword, salt);
  const now = new Date();

  sheet.appendRow([email, nickname, fullName, hash, salt, true, now, now, '{}']);

  sendMail(
    email,
    '【人生の棚卸し年表】仮パスワードのご案内',
    buildTempPasswordMailBody(nickname, tempPassword, '新規登録')
  );

  return { success: true, message: 'ご登録のメールアドレス宛に仮パスワードをお送りしました。メールをご確認のうえログインしてください。' };
}

function handleLogin(body) {
  const email = normalizeEmail(body.email);
  const password = body.password || '';
  const agreedToTerms = body.agreedToTerms === true;

  if (!isValidEmail(email) || !password) {
    return { success: false, error: 'メールアドレスとパスワードを入力してください' };
  }
  if (!agreedToTerms) {
    return { success: false, error: '注意事項・免責事項への同意が必要です' };
  }

  if (isLockedOut(email)) {
    return { success: false, error: 'ログイン試行回数が上限に達しました。しばらく時間をおいて再度お試しください。' };
  }

  const sheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(sheet, email);
  if (rowIdx === -1) {
    registerLoginFail(email);
    return { success: false, error: 'メールアドレスまたはパスワードが正しくありません' };
  }

  const row = getUserRowValues(sheet, rowIdx);

  if (hashPassword(password, row.salt) !== row.passwordHash) {
    registerLoginFail(email);
    return { success: false, error: 'メールアドレスまたはパスワードが正しくありません' };
  }

  clearLoginFail(email);
  logConsent(email, row.mustChangePassword ? 'login_temp' : 'login');

  if (row.mustChangePassword) {
    return { success: true, mustChangePassword: true };
  }

  const token = createSession(email);
  return { success: true, mustChangePassword: false, sessionToken: token, nickname: row.nickname };
}

function handleChangePassword(body) {
  const email = normalizeEmail(body.email);
  const currentPassword = body.currentPassword || '';
  const newPassword = body.newPassword || '';

  if (!isValidEmail(email) || !currentPassword || !newPassword) {
    return { success: false, error: '入力内容を確認してください' };
  }
  const pwError = validatePasswordStrength(newPassword);
  if (pwError) return { success: false, error: pwError };

  if (isLockedOut(email)) {
    return { success: false, error: 'しばらく時間をおいて再度お試しください。' };
  }

  const sheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(sheet, email);
  if (rowIdx === -1) {
    registerLoginFail(email);
    return { success: false, error: '現在のパスワードが正しくありません' };
  }

  const row = getUserRowValues(sheet, rowIdx);

  if (hashPassword(currentPassword, row.salt) !== row.passwordHash) {
    registerLoginFail(email);
    return { success: false, error: '現在のパスワードが正しくありません' };
  }

  clearLoginFail(email);

  const newSalt = Utilities.getUuid();
  const newHash = hashPassword(newPassword, newSalt);
  sheet.getRange(rowIdx, USERS_COL.passwordHash).setValue(newHash);
  sheet.getRange(rowIdx, USERS_COL.salt).setValue(newSalt);
  sheet.getRange(rowIdx, USERS_COL.mustChangePassword).setValue(false);
  sheet.getRange(rowIdx, USERS_COL.updatedAt).setValue(new Date());

  const token = createSession(email);
  return { success: true, sessionToken: token, nickname: row.nickname };
}

// v4.12: ログイン中のパスワード変更（アカウントメニューから）
function handleUpdatePassword(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const email = session.email;
  const currentPassword = body.currentPassword || '';
  const newPassword = body.newPassword || '';

  if (!currentPassword || !newPassword) {
    return { success: false, error: '現在のパスワードと新しいパスワードを入力してください' };
  }
  const pwError = validatePasswordStrength(newPassword);
  if (pwError) return { success: false, error: pwError };
  if (newPassword === currentPassword) {
    return { success: false, error: '現在のパスワードとは異なるパスワードを設定してください' };
  }

  if (isLockedOut(email)) {
    return { success: false, error: '試行回数が上限に達しました。しばらく時間をおいて再度お試しください。' };
  }

  const sheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(sheet, email);
  if (rowIdx === -1) return { success: false, error: 'ユーザーが見つかりません' };

  const row = getUserRowValues(sheet, rowIdx);
  if (hashPassword(currentPassword, row.salt) !== row.passwordHash) {
    registerLoginFail(email);
    return { success: false, error: '現在のパスワードが正しくありません' };
  }
  clearLoginFail(email);

  const newSalt = Utilities.getUuid();
  sheet.getRange(rowIdx, USERS_COL.passwordHash).setValue(hashPassword(newPassword, newSalt));
  sheet.getRange(rowIdx, USERS_COL.salt).setValue(newSalt);
  sheet.getRange(rowIdx, USERS_COL.mustChangePassword).setValue(false);
  sheet.getRange(rowIdx, USERS_COL.updatedAt).setValue(new Date());

  // 今使っている端末以外のログインを解除
  const signedOut = deleteOtherSessions(email, body.sessionToken);

  // 本人へのお知らせ（送信に失敗しても変更自体は成功扱い）
  try {
    sendMail(
      email,
      '【人生の棚卸し年表】パスワード変更のお知らせ',
      [
        row.nickname + ' 様',
        '',
        '人生の棚卸し年表のパスワードが変更されました。',
        '日時：' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm'),
        '',
        'お心当たりがない場合は、ログイン画面の「パスワードを忘れた方」から',
        '仮パスワードを再発行し、パスワードを設定し直してください。',
        '',
        '――――――――――',
        getSenderName(),
      ].join('\n')
    );
  } catch (err) {
    console.error(err);
  }

  return { success: true, signedOutOthers: signedOut };
}

// 指定メールアドレスのセッションのうち、keepToken 以外を削除して件数を返す
function deleteOtherSessions(email, keepToken) {
  const sheet = getSheet(SHEET_SESSIONS);
  const data = sheet.getDataRange().getValues();
  let count = 0;
  for (let i = data.length - 1; i >= 1; i--) {
    if (normalizeEmail(data[i][1]) === email && data[i][0] !== keepToken) {
      sheet.deleteRow(i + 1);
      count++;
    }
  }
  return count;
}

function handleForgotPassword(body) {
  const email = normalizeEmail(body.email);
  const generic = { success: true, message: 'ご登録のメールアドレス宛にご案内をお送りしました（ご登録がない場合はメールは届きません）。' };

  if (!isValidEmail(email)) return generic;
  if (isLockedOut('reset_' + email)) return generic;

  const sheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(sheet, email);
  if (rowIdx === -1) {
    registerLoginFail('reset_' + email);
    return generic; // アカウント有無を漏らさない
  }

  const nickname = sheet.getRange(rowIdx, USERS_COL.nickname).getValue();
  const tempPassword = generateTempPassword();
  const newSalt = Utilities.getUuid();
  const newHash = hashPassword(tempPassword, newSalt);

  sheet.getRange(rowIdx, USERS_COL.passwordHash).setValue(newHash);
  sheet.getRange(rowIdx, USERS_COL.salt).setValue(newSalt);
  sheet.getRange(rowIdx, USERS_COL.mustChangePassword).setValue(true);
  sheet.getRange(rowIdx, USERS_COL.updatedAt).setValue(new Date());

  sendMail(
    email,
    '【人生の棚卸し年表】仮パスワード再発行のご案内',
    buildTempPasswordMailBody(nickname, tempPassword, 'パスワード再発行')
  );

  registerLoginFail('reset_' + email); // 連続再発行の悪用を軽減
  return generic;
}

function handleValidateSession(body) {
  const session = getValidSession(body.sessionToken);
  if (!session) return { success: false, valid: false };

  const sheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(sheet, session.email);
  if (rowIdx === -1) return { success: false, valid: false };

  const nickname = sheet.getRange(rowIdx, USERS_COL.nickname).getValue();
  return { success: true, valid: true, email: session.email, nickname };
}

function handleUpdateNickname(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const newNickname = (body.newNickname || '').trim();
  if (!newNickname) return { success: false, error: 'ニックネームを入力してください' };
  if (newNickname.length > 30) return { success: false, error: 'ニックネームは30文字以内で入力してください' };

  const sheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(sheet, session.email);
  if (rowIdx === -1) return { success: false, error: 'ユーザーが見つかりません' };

  sheet.getRange(rowIdx, USERS_COL.nickname).setValue(newNickname);
  sheet.getRange(rowIdx, USERS_COL.updatedAt).setValue(new Date());

  return { success: true, nickname: newNickname };
}

function handleLogout(body) {
  const token = body.sessionToken;
  if (!token) return { success: true };
  const sheet = getSheet(SHEET_SESSIONS);
  const data = sheet.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if (data[i][0] === token) {
      sheet.deleteRow(i + 1);
      break;
    }
  }
  return { success: true };
}

// ==========================================================
// 年表データ（プロフィール・出来事）アクション
// すべてセッション認証必須。データの所有者チェック（IDOR対策）あり。
// ==========================================================

function handleGetData(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const usersSheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(usersSheet, session.email);
  if (rowIdx === -1) return { success: false, error: 'ユーザーが見つかりません' };

  const row = getUserRowValues(usersSheet, rowIdx);
  let profile = {};
  try {
    profile = JSON.parse(row.profileJson || '{}');
  } catch (err) {
    profile = {};
  }

  const entries = listEntriesForEmail(session.email);

  return { success: true, profile: profile, entries: entries, nickname: row.nickname };
}

function handleUpdateProfile(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const profile = body.profile || {};
  const safeProfile = {
    name: String(profile.name || '').slice(0, 50),
    birthYear: profile.birthYear ? String(profile.birthYear).slice(0, 4) : '',
    birthMonth: profile.birthMonth ? String(profile.birthMonth).slice(0, 2) : '',
    birthDay: profile.birthDay ? String(profile.birthDay).slice(0, 2) : '',
  };
  const bgm = sanitizeBgm(profile.bgm);
  if (bgm) safeProfile.bgm = bgm;

  const sheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(sheet, session.email);
  if (rowIdx === -1) return { success: false, error: 'ユーザーが見つかりません' };

  sheet.getRange(rowIdx, USERS_COL.profileJson).setValue(JSON.stringify(safeProfile));
  sheet.getRange(rowIdx, USERS_COL.updatedAt).setValue(new Date());

  return { success: true, profile: safeProfile };
}

function handleAddEntry(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const input = body.entry || {};
  const validation = validateEntryInput(input);
  if (validation.error) return { success: false, error: validation.error };

  const sheet = getSheet(SHEET_ENTRIES);
  const id = Utilities.getUuid();
  const now = new Date();

  sheet.appendRow([
    id,
    session.email,
    validation.value.year,
    validation.value.month,
    validation.value.title,
    validation.value.category,
    validation.value.memo,
    validation.value.videoUrl,
    now,
    now,
    validation.value.photoUrl,
    JSON.stringify({ links: validation.value.links, files: validation.value.files, photos: validation.value.photos }),
  ]);
  ensureEntriesAttachmentsHeader(sheet);

  return {
    success: true,
    entry: {
      id: id,
      year: validation.value.year,
      month: validation.value.month,
      title: validation.value.title,
      category: validation.value.category,
      memo: validation.value.memo,
      videoUrl: validation.value.videoUrl,
      photoUrl: validation.value.photoUrl,
      photos: validation.value.photos,
      links: validation.value.links,
      files: validation.value.files,
    },
  };
}

function handleUpdateEntry(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const id = body.id;
  if (!id) return { success: false, error: 'IDが指定されていません' };

  const input = body.entry || {};
  const validation = validateEntryInput(input);
  if (validation.error) return { success: false, error: validation.error };

  const sheet = getSheet(SHEET_ENTRIES);
  const rowIdx = findEntryRow(sheet, id);
  if (rowIdx === -1) return { success: false, error: '対象のデータが見つかりません' };

  // 所有者チェック（他人のデータを書き換えられないようにする）
  const ownerEmail = sheet.getRange(rowIdx, ENTRIES_COL.email).getValue();
  if (normalizeEmail(ownerEmail) !== session.email) {
    return { success: false, error: 'この操作を行う権限がありません' };
  }

  sheet.getRange(rowIdx, ENTRIES_COL.year).setValue(validation.value.year);
  sheet.getRange(rowIdx, ENTRIES_COL.month).setValue(validation.value.month);
  sheet.getRange(rowIdx, ENTRIES_COL.title).setValue(validation.value.title);
  sheet.getRange(rowIdx, ENTRIES_COL.category).setValue(validation.value.category);
  sheet.getRange(rowIdx, ENTRIES_COL.memo).setValue(validation.value.memo);
  sheet.getRange(rowIdx, ENTRIES_COL.videoUrl).setValue(validation.value.videoUrl);
  sheet.getRange(rowIdx, ENTRIES_COL.photoUrl).setValue(validation.value.photoUrl);
  sheet.getRange(rowIdx, ENTRIES_COL.attachmentsJson)
    .setValue(JSON.stringify({ links: validation.value.links, files: validation.value.files, photos: validation.value.photos }));
  ensureEntriesAttachmentsHeader(sheet);
  sheet.getRange(rowIdx, ENTRIES_COL.updatedAt).setValue(new Date());

  return {
    success: true,
    entry: {
      id: id,
      year: validation.value.year,
      month: validation.value.month,
      title: validation.value.title,
      category: validation.value.category,
      memo: validation.value.memo,
      videoUrl: validation.value.videoUrl,
      photoUrl: validation.value.photoUrl,
      photos: validation.value.photos,
      links: validation.value.links,
      files: validation.value.files,
    },
  };
}

function handleDeleteEntry(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const id = body.id;
  if (!id) return { success: false, error: 'IDが指定されていません' };

  const sheet = getSheet(SHEET_ENTRIES);
  const rowIdx = findEntryRow(sheet, id);
  if (rowIdx === -1) return { success: true }; // 既に無ければ成功扱い

  const ownerEmail = sheet.getRange(rowIdx, ENTRIES_COL.email).getValue();
  if (normalizeEmail(ownerEmail) !== session.email) {
    return { success: false, error: 'この操作を行う権限がありません' };
  }

  sheet.deleteRow(rowIdx);
  return { success: true };
}

// ==========================================================
// 写真アップロード（Googleドライブ保存）
// リサイズはフロント側(canvas)で行ってから送信される想定。
// ==========================================================

function handleUploadPhoto(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const base64Data = body.base64Data || '';
  const mimeType = body.mimeType || '';
  const filename = String(body.filename || 'photo.jpg').slice(0, 100);

  if (!base64Data) return { success: false, error: '画像データがありません' };
  if (['image/jpeg', 'image/png', 'image/webp'].indexOf(mimeType) === -1) {
    return { success: false, error: '対応していない画像形式です（JPEG/PNG/WEBPのみ）' };
  }
  if (base64Data.length > MAX_PHOTO_BASE64_CHARS) {
    return { success: false, error: '画像サイズが大きすぎます。もう少し小さい画像でお試しください。' };
  }

  try {
    const bytes = Utilities.base64Decode(base64Data);
    const blob = Utilities.newBlob(bytes, mimeType, filename);

    const folder = getOrCreateUserPhotoFolder(session.email);
    const file = folder.createFile(blob);
    // リンクを知っている全員が閲覧可能に設定（アプリ内で画像を表示するために必要）
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    const fileId = file.getId();
    const url = drivePhotoUrl(fileId);

    return { success: true, photoUrl: url, fileId: fileId };
  } catch (err) {
    console.error(err);
    return { success: false, error: '画像のアップロードに失敗しました' };
  }
}

// PDFアップロード（Googleドライブ保存）
function handleUploadFile(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const base64Data = body.base64Data || '';
  const mimeType = body.mimeType || '';
  let filename = String(body.filename || 'document.pdf').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
  if (!/\.pdf$/i.test(filename)) filename += '.pdf';

  if (!base64Data) return { success: false, error: 'ファイルデータがありません' };
  if (mimeType !== 'application/pdf') return { success: false, error: 'PDFファイルのみ登録できます' };
  if (base64Data.length > MAX_FILE_BASE64_CHARS) {
    return { success: false, error: 'ファイルサイズが大きすぎます（10MBまで）' };
  }

  try {
    const bytes = Utilities.base64Decode(base64Data);
    if (bytes.length > MAX_PDF_BYTES) {
      return { success: false, error: 'ファイルサイズが大きすぎます（10MBまで）' };
    }
    // 先頭が「%PDF」であることを確認（拡張子だけ変えた別ファイルを弾く）
    if (bytes.length < 4 || bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46) {
      return { success: false, error: 'PDFファイルとして読み込めませんでした' };
    }
    const blob = Utilities.newBlob(bytes, 'application/pdf', filename);
    const folder = getOrCreateUserFileFolder(session.email);
    const file = folder.createFile(blob);
    // リンクを知っている全員が閲覧可能（アプリから開くために必要）
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    const fileId = file.getId();
    return {
      success: true,
      file: { fileId: fileId, name: filename, url: 'https://drive.google.com/file/d/' + fileId + '/view', size: bytes.length },
    };
  } catch (err) {
    console.error(err);
    return { success: false, error: 'ファイルのアップロードに失敗しました' };
  }
}

// ==========================================================
// Googleドライブからの写真取り込み（v4.8）
// 会員自身のGoogleドライブにある写真／フォルダーの「リンク」を受け取り、
// 縮小コピーを会員の写真フォルダー（jibun-nenpyo-photos/{メール}/）に保存する。
// GASは管理者アカウントで動くため、会員のドライブを直接は見られない。
// そのため共有設定「リンクを知っている全員」のものだけを対象にする
// （管理者アカウントの非公開ファイルを取り込まれないようにする安全策も兼ねる）。
// ==========================================================

// URL（フォルダー / ファイル / open?id= / ID直貼り）からIDを取り出す
function extractDriveIdFromUrl(url) {
  const u = String(url || '').trim();
  if (/^[A-Za-z0-9_-]{20,100}$/.test(u)) return u;
  let m = u.match(/\/folders\/([A-Za-z0-9_-]{10,100})/);
  if (m) return m[1];
  m = u.match(/\/file\/d\/([A-Za-z0-9_-]{10,100})/);
  if (m) return m[1];
  m = u.match(/\/d\/([A-Za-z0-9_-]{10,100})/);
  if (m) return m[1];
  m = u.match(/[?&]id=([A-Za-z0-9_-]{10,100})/);
  return m ? m[1] : '';
}

function isLinkShared(item) {
  try {
    const a = item.getSharingAccess();
    return a === DriveApp.Access.ANYONE_WITH_LINK || a === DriveApp.Access.ANYONE;
  } catch (e) {
    return false;
  }
}

// 本人または親フォルダー（数階層まで）が「リンクを知っている全員」で共有されているか
function isAccessibleByLink(item) {
  if (isLinkShared(item)) return true;
  let current = [item];
  for (let depth = 0; depth < 5 && current.length > 0; depth++) {
    const next = [];
    for (let i = 0; i < current.length; i++) {
      try {
        const parents = current[i].getParents();
        while (parents.hasNext()) {
          const p = parents.next();
          if (isLinkShared(p)) return true;
          next.push(p);
        }
      } catch (e) { /* 見えない親はスキップ */ }
    }
    current = next;
  }
  return false;
}

// URLの resourcekey=…（2021年以前に共有されたファイルに付くことがある）
function extractResourceKeyFromUrl(url) {
  const m = String(url || '').match(/[?&]resourcekey=([A-Za-z0-9_-]{5,200})/i);
  return m ? m[1] : '';
}

// v4.8.2: 取り込んでよいか判定
// ・会員など「管理者以外」のファイル … 管理者アカウントで開けた時点で共有されているのでOK
//   （閲覧者の立場では共有設定そのものを読めないことが多く、v4.8.0ではここで誤って弾いていた）
// ・管理者アカウント自身のファイル … 「リンクを知っている全員」で共有されているものだけOK
//   （管理者の非公開ファイルを他の会員に取り込まれないようにするため）
function canImportFromDrive(item) {
  let me = '';
  try { me = Session.getEffectiveUser().getEmail(); } catch (e) { me = ''; }
  if (!me) return isAccessibleByLink(item);
  let ownerEmail = '';
  try {
    const owner = item.getOwner();
    ownerEmail = owner ? owner.getEmail() : '';
  } catch (e) {
    ownerEmail = '';
  }
  if (ownerEmail && ownerEmail.toLowerCase() === me.toLowerCase()) return isAccessibleByLink(item);
  return true;
}

function openDriveFile(id, resourceKey) {
  return resourceKey ? DriveApp.getFileByIdAndResourceKey(id, resourceKey) : DriveApp.getFileById(id);
}

function openDriveFolder(id, resourceKey) {
  return resourceKey ? DriveApp.getFolderByIdAndResourceKey(id, resourceKey) : DriveApp.getFolderById(id);
}

// IDから写真またはフォルダーを開く。開けなければ { error } を返す
function openDriveItem(id, resourceKey) {
  const errors = [];
  try {
    const f = openDriveFile(id, resourceKey);
    if (f.getMimeType() === MimeType.FOLDER) return { item: openDriveFolder(id, resourceKey), isFolder: true };
    return { item: f, isFolder: false };
  } catch (e) {
    errors.push(String(e && e.message || e));
  }
  try {
    const folder = openDriveFolder(id, resourceKey);
    folder.getName();
    return { item: folder, isFolder: true };
  } catch (e) {
    errors.push(String(e && e.message || e));
  }
  console.warn('openDriveItem failed: ' + id + ' / ' + errors.join(' | '));
  return { error: errors.join(' | ').slice(0, 200) };
}

function isImageMime(mimeType) {
  return String(mimeType || '').indexOf('image/') === 0;
}

// v4.9.1: 音声ファイル（作曲した曲など）。Driveでは audio/* 以外の種類になることもあるので拡張子でも判定
const AUDIO_EXT_RE = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|wma|webm)$/i;
function isAudioFile(mimeType, name) {
  const mt = String(mimeType || '');
  if (mt.indexOf('audio/') === 0) return true;
  return AUDIO_EXT_RE.test(String(name || ''));
}

function collectDriveImages(folder, includeSub, depth, pathLabel, out, matcher) {
  matcher = matcher || function (mt) { return isImageMime(mt); };
  const files = folder.getFiles();
  while (files.hasNext() && out.length < DRIVE_IMPORT_MAX_LIST) {
    const f = files.next();
    let mt = '';
    try { mt = f.getMimeType(); } catch (e) { continue; }
    if (!matcher(mt, f.getName())) continue;
    let rk = '';
    try { rk = f.getResourceKey() || ''; } catch (e) { rk = ''; }
    out.push({ id: f.getId(), resourceKey: rk, name: f.getName(), mimeType: mt, size: f.getSize(), folder: pathLabel });
  }
  if (!includeSub || depth >= DRIVE_IMPORT_MAX_SUBFOLDER_DEPTH) return;
  const subs = folder.getFolders();
  const subList = [];
  while (subs.hasNext()) subList.push(subs.next());
  subList.sort(function (a, b) { return a.getName() < b.getName() ? -1 : a.getName() > b.getName() ? 1 : 0; });
  for (let i = 0; i < subList.length && out.length < DRIVE_IMPORT_MAX_LIST; i++) {
    const sub = subList[i];
    collectDriveImages(sub, true, depth + 1, (pathLabel ? pathLabel + ' / ' : '') + sub.getName(), out, matcher);
  }
}

// 写真またはフォルダーのリンクから、取り込める画像の一覧を返す
// v4.9.1: mediaType='audio' のときは音声ファイル（BGM用の作曲した曲など）の一覧を返す
function handleListDriveImages(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };
  const isAudio = body.mediaType === 'audio';
  const word = isAudio ? '曲' : '写真';
  const matcher = isAudio ? isAudioFile : function (mt) { return isImageMime(mt); };

  const url = String(body.url || '').trim();
  if (!url) return { success: false, error: 'GoogleドライブのURLを貼り付けてください' };
  if (/photos\.google\.com|photos\.app\.goo\.gl/i.test(url)) {
    return { success: false, error: 'Googleフォトのリンクには対応していません。写真をGoogleドライブのフォルダーに入れてから、そのフォルダーのリンクを貼り付けてください。' };
  }
  const id = extractDriveIdFromUrl(url);
  if (!id) return { success: false, error: 'GoogleドライブのURLを読み取れませんでした。「リンクをコピー」で取得したURLを貼り付けてください。' };

  const resourceKey = extractResourceKeyFromUrl(url);
  const opened = openDriveItem(id, resourceKey);
  if (opened.error) {
    return {
      success: false,
      error: word + '・フォルダーを開けませんでした。Googleドライブの共有設定で「一般的なアクセス」が「リンクを知っている全員」になっているか、URLが正しいか確認してください。',
      detail: opened.error,
    };
  }
  const item = opened.item;
  const isFolder = opened.isFolder;
  if (!canImportFromDrive(item)) {
    return { success: false, error: 'このフォルダー（' + word + '）は共有設定が「制限付き」のままです。「一般的なアクセス」を「リンクを知っている全員」にしてから、もう一度お試しください。' };
  }

  if (!isFolder) {
    const mt = item.getMimeType();
    if (!matcher(mt, item.getName())) {
      return { success: false, error: isAudio
        ? 'このリンクは音声ファイルではありません（曲のファイルか、曲の入ったフォルダーのリンクを貼り付けてください）'
        : 'このリンクは画像ファイルではありません（写真または写真の入ったフォルダーのリンクを貼り付けてください）' };
    }
    return {
      success: true,
      kind: 'file',
      name: item.getName(),
      items: [{ id: item.getId(), resourceKey: resourceKey, name: item.getName(), mimeType: mt, size: item.getSize(), folder: '' }],
      truncated: false,
    };
  }

  const items = [];
  try {
    collectDriveImages(item, !!body.includeSubfolders, 0, '', items, matcher);
  } catch (e) {
    console.error(e);
    if (items.length === 0) {
      return { success: false, error: 'フォルダーの中身を読み込めませんでした。時間をおいて再度お試しください。', detail: String(e && e.message || e).slice(0, 200) };
    }
  }
  return {
    success: true,
    kind: 'folder',
    name: item.getName(),
    items: items,
    truncated: items.length >= DRIVE_IMPORT_MAX_LIST,
  };
}

// 縮小版（長辺1600px・JPEG）を取得。取れなければ元画像（10MBまで）を使う
function fetchResizedDriveImage(src) {
  const thumbUrl = 'https://drive.google.com/thumbnail?id=' + src.getId() + '&sz=' + DRIVE_IMPORT_THUMB_SIZE;
  const attempts = [
    { muteHttpExceptions: true, followRedirects: true },
    { muteHttpExceptions: true, followRedirects: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } },
  ];
  for (let i = 0; i < attempts.length; i++) {
    try {
      const res = UrlFetchApp.fetch(thumbUrl, attempts[i]);
      const headers = res.getHeaders();
      const ct = String(headers['Content-Type'] || headers['content-type'] || '').split(';')[0].trim();
      if (res.getResponseCode() === 200 && isImageMime(ct)) {
        const blob = res.getBlob();
        if (blob.getBytes().length > 1000) {
          blob.setContentType(ct);
          return blob;
        }
      }
    } catch (e) {
      console.warn('thumbnail fetch failed: ' + e);
    }
  }
  const mt = src.getMimeType();
  if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].indexOf(mt) !== -1 && src.getSize() <= DRIVE_IMPORT_MAX_ORIGINAL_BYTES) {
    return src.getBlob();
  }
  return null;
}

// 選ばれた画像を縮小コピーして会員の写真フォルダーに保存（1回 最大5枚）
function handleImportDrivePhotos(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const ids = (Array.isArray(body.fileIds) ? body.fileIds : []).slice(0, DRIVE_IMPORT_MAX_PER_CALL);
  if (ids.length === 0) return { success: false, error: '取り込む写真が選ばれていません' };

  const folder = getOrCreateUserPhotoFolder(session.email);
  const photos = [];
  const errors = [];

  ids.forEach(function (raw) {
    const id = String((raw && typeof raw === 'object') ? raw.id || '' : raw || '');
    const resourceKey = String((raw && typeof raw === 'object') ? raw.resourceKey || '' : '');
    if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) {
      errors.push({ id: id, name: '', error: '写真のIDが正しくありません' });
      return;
    }
    let src = null;
    let name = '';
    try {
      src = openDriveFile(id, /^[A-Za-z0-9_-]{0,200}$/.test(resourceKey) ? resourceKey : '');
      name = src.getName();
    } catch (e) {
      errors.push({ id: id, name: '', error: '写真を開けませんでした（共有設定をご確認ください）' });
      return;
    }
    try {
      if (!isImageMime(src.getMimeType())) {
        errors.push({ id: id, name: name, error: '画像ファイルではありません' });
        return;
      }
      if (!canImportFromDrive(src)) {
        errors.push({ id: id, name: name, error: '共有設定が「リンクを知っている全員」になっていません' });
        return;
      }
      const blob = fetchResizedDriveImage(src);
      if (!blob) {
        errors.push({ id: id, name: name, error: 'この画像は取り込めませんでした（大きすぎるか、未対応の形式です）' });
        return;
      }
      const ext = blob.getContentType() === 'image/png' ? '.png' : blob.getContentType() === 'image/webp' ? '.webp' : '.jpg';
      blob.setName(String(name).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 90) + ext);

      const file = folder.createFile(blob);
      // リンクを知っている全員が閲覧可能に設定（アプリ内で画像を表示するために必要）
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const fileId = file.getId();
      photos.push({ sourceId: id, name: name, fileId: fileId, url: drivePhotoUrl(fileId) });
    } catch (err) {
      console.error(err);
      errors.push({ id: id, name: name, error: '取り込みに失敗しました' });
    }
  });

  return { success: true, photos: photos, errors: errors };
}

// v4.9.1: BGM用の曲ファイル（作曲した曲など）をアップロードしてDriveに保存
function handleUploadAudio(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const base64Data = body.base64Data || '';
  let mimeType = String(body.mimeType || '');
  const filename = String(body.filename || 'music.mp3').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
  if (!base64Data) return { success: false, error: 'ファイルデータがありません' };
  if (!isAudioFile(mimeType, filename)) return { success: false, error: '音声ファイル（mp3・m4a・wavなど）のみ登録できます' };
  if (base64Data.length > MAX_AUDIO_BASE64_CHARS) return { success: false, error: 'ファイルが大きすぎます（1曲15MBまで）' };
  if (mimeType.indexOf('audio/') !== 0) mimeType = 'audio/mpeg';

  try {
    const bytes = Utilities.base64Decode(base64Data);
    if (bytes.length > MAX_AUDIO_BYTES) return { success: false, error: 'ファイルが大きすぎます（1曲15MBまで）' };
    const rootFolders = DriveApp.getFoldersByName(AUDIO_DRIVE_FOLDER_NAME);
    const root = rootFolders.hasNext() ? rootFolders.next() : DriveApp.createFolder(AUDIO_DRIVE_FOLDER_NAME);
    const userFolders = root.getFoldersByName(session.email);
    const folder = userFolders.hasNext() ? userFolders.next() : root.createFolder(session.email);
    const file = folder.createFile(Utilities.newBlob(bytes, mimeType, filename));
    // リンクを知っている全員が再生可能（アプリ内で流すために必要）
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    const fileId = file.getId();
    return { success: true, fileId: fileId, url: 'https://drive.google.com/uc?export=download&id=' + fileId, size: bytes.length };
  } catch (err) {
    console.error(err);
    return { success: false, error: '曲のアップロードに失敗しました' };
  }
}

// v4.9.2: Googleドライブの曲データを返す（ブラウザがドライブのリンクを直接再生できないため、GAS経由で渡す）
function handleGetAudio(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const id = String(body.fileId || '');
  const resourceKey = String(body.resourceKey || '');
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(id) || !/^[A-Za-z0-9_-]{0,200}$/.test(resourceKey)) {
    return { success: false, error: '曲の指定が正しくありません' };
  }
  let file;
  try {
    file = openDriveFile(id, resourceKey);
  } catch (e) {
    return { success: false, error: '曲のファイルを開けませんでした（削除されたか、共有が「制限付き」に戻された可能性があります）' };
  }
  try {
    if (!isAudioFile(file.getMimeType(), file.getName())) return { success: false, error: '音声ファイルではありません' };
    if (!canImportFromDrive(file)) return { success: false, error: '曲のファイルの共有設定が「制限付き」になっています' };
    if (file.getSize() > MAX_AUDIO_STREAM_BYTES) return { success: false, error: '曲のファイルが大きすぎます（30MBまで）' };
    const blob = file.getBlob();
    let mimeType = blob.getContentType() || file.getMimeType() || '';
    if (mimeType.indexOf('audio/') !== 0) {
      const ext = (String(file.getName()).match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
      mimeType = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm' }[ext] || 'audio/mpeg';
    }
    return { success: true, mimeType: mimeType, base64Data: Utilities.base64Encode(blob.getBytes()) };
  } catch (err) {
    console.error(err);
    return { success: false, error: '曲の読み込みに失敗しました' };
  }
}

function getOrCreateUserFileFolder(email) {
  const rootFolders = DriveApp.getFoldersByName(FILE_DRIVE_FOLDER_NAME);
  const rootFolder = rootFolders.hasNext() ? rootFolders.next() : DriveApp.createFolder(FILE_DRIVE_FOLDER_NAME);
  const userFolders = rootFolder.getFoldersByName(email);
  return userFolders.hasNext() ? userFolders.next() : rootFolder.createFolder(email);
}

function getOrCreateUserPhotoFolder(email) {
  const rootFolders = DriveApp.getFoldersByName(PHOTO_DRIVE_FOLDER_NAME);
  const rootFolder = rootFolders.hasNext() ? rootFolders.next() : DriveApp.createFolder(PHOTO_DRIVE_FOLDER_NAME);

  const userFolders = rootFolder.getFoldersByName(email);
  return userFolders.hasNext() ? userFolders.next() : rootFolder.createFolder(email);
}

function listEntriesForEmail(email) {
  const sheet = getSheet(SHEET_ENTRIES);
  const data = sheet.getDataRange().getValues();
  const result = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (normalizeEmail(row[ENTRIES_COL.email - 1]) !== email) continue;
    const att = parseAttachments(row[ENTRIES_COL.attachmentsJson - 1]);
    const photoUrl = row[ENTRIES_COL.photoUrl - 1] || '';
    // 旧データ（写真1枚・photoUrl列のみ）は photos に1枚として入れて返す
    const photos = att.photos.length > 0 ? att.photos : (photoUrl ? [{ fileId: extractDriveFileId(photoUrl), url: photoUrl }] : []);
    result.push({
      id: row[ENTRIES_COL.id - 1],
      year: row[ENTRIES_COL.year - 1],
      month: row[ENTRIES_COL.month - 1] || null,
      title: row[ENTRIES_COL.title - 1],
      category: row[ENTRIES_COL.category - 1],
      memo: row[ENTRIES_COL.memo - 1] || '',
      videoUrl: row[ENTRIES_COL.videoUrl - 1] || '',
      photoUrl: photos.length > 0 ? photos[0].url : '',
      photos: photos,
      links: att.links,
      files: att.files,
    });
  }
  result.sort(function (a, b) { return a.year - b.year || (a.month || 0) - (b.month || 0); });
  return result;
}

function findEntryRow(sheet, id) {
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][ENTRIES_COL.id - 1] === id) return i + 1; // 1-indexed row number
  }
  return -1;
}

function validateEntryInput(input) {
  const year = parseInt(input.year, 10);
  if (!year || isNaN(year) || year < 1900 || year > 2100) {
    return { error: '有効な年を入力してください' };
  }
  const title = String(input.title || '').trim();
  if (!title) return { error: '出来事を入力してください' };
  if (title.length > 200) return { error: '出来事は200文字以内で入力してください' };

  const month = input.month ? parseInt(input.month, 10) : null;
  if (month !== null && (isNaN(month) || month < 1 || month > 12)) {
    return { error: '月の指定が正しくありません' };
  }

  const validCategories = ['work', 'family', 'hobby', 'general'];
  const category = validCategories.indexOf(input.category) !== -1 ? input.category : 'general';
  const memo = String(input.memo || '').slice(0, 1000);
  const videoUrl = String(input.videoUrl || '').slice(0, 500);

  // 写真（v4.6: 複数枚。uploadPhotoで保存済みのDriveファイルのみ受け付ける。1枚目が表紙）
  let rawPhotos = Array.isArray(input.photos) ? input.photos : [];
  if (rawPhotos.length === 0 && input.photoUrl) rawPhotos = [{ url: input.photoUrl }]; // 旧画面からの送信
  if (rawPhotos.length > MAX_PHOTOS_PER_ENTRY) return { error: '写真は' + MAX_PHOTOS_PER_ENTRY + '枚までです' };
  const photos = [];
  const seenPhoto = {};
  for (let i = 0; i < rawPhotos.length; i++) {
    const p = rawPhotos[i] || {};
    const fileId = String(p.fileId || extractDriveFileId(p.url) || '');
    if (/^[A-Za-z0-9_-]{10,100}$/.test(fileId)) {
      if (seenPhoto[fileId]) continue;
      seenPhoto[fileId] = true;
      photos.push({ fileId: fileId, url: drivePhotoUrl(fileId) });
    } else {
      // Drive以外のURLで登録された古い写真はそのまま残す
      const url = String(p.url || '').trim();
      if (/^https:\/\/[^\s]+$/i.test(url) && url.length <= 500 && !seenPhoto[url]) {
        seenPhoto[url] = true;
        photos.push({ fileId: '', url: url });
      }
    }
  }
  const photoUrl = photos.length > 0 ? photos[0].url : '';

  // ホームページURL
  const rawLinks = Array.isArray(input.links) ? input.links : [];
  if (rawLinks.length > MAX_LINKS_PER_ENTRY) return { error: 'ホームページURLは' + MAX_LINKS_PER_ENTRY + '件までです' };
  const links = [];
  for (let i = 0; i < rawLinks.length; i++) {
    const url = String((rawLinks[i] && rawLinks[i].url) || '').trim();
    if (!url) continue;
    if (!/^https?:\/\/[^\s]+$/i.test(url) || url.length > 1000) {
      return { error: 'ホームページURLの形式が正しくありません：' + url.slice(0, 60) };
    }
    links.push({ url: url, title: String((rawLinks[i] && rawLinks[i].title) || '').trim().slice(0, 100) });
  }

  // PDFファイル（uploadFileで保存済みのDriveファイルのみ受け付ける）
  const rawFiles = Array.isArray(input.files) ? input.files : [];
  if (rawFiles.length > MAX_FILES_PER_ENTRY) return { error: 'PDFファイルは' + MAX_FILES_PER_ENTRY + '件までです' };
  const files = [];
  for (let i = 0; i < rawFiles.length; i++) {
    const f = rawFiles[i] || {};
    const fileId = String(f.fileId || '');
    if (!/^[A-Za-z0-9_-]{10,100}$/.test(fileId)) continue;
    files.push({
      fileId: fileId,
      name: String(f.name || 'document.pdf').slice(0, 120),
      url: 'https://drive.google.com/file/d/' + fileId + '/view',
      size: Math.max(0, parseInt(f.size, 10) || 0),
    });
  }

  return { value: { year: year, month: month, title: title, category: category, memo: memo, videoUrl: videoUrl, photoUrl: photoUrl, photos: photos, links: links, files: files } };
}

function parseAttachments(raw) {
  let obj = {};
  try { obj = JSON.parse(raw || '{}') || {}; } catch (err) { obj = {}; }
  return {
    links: Array.isArray(obj.links) ? obj.links : [],
    files: Array.isArray(obj.files) ? obj.files : [],
    photos: Array.isArray(obj.photos) ? obj.photos : [],
  };
}

// DriveのURL（thumbnail?id=… / file/d/…/）からファイルIDを取り出す
function extractDriveFileId(url) {
  const u = String(url || '');
  let m = u.match(/[?&]id=([A-Za-z0-9_-]{10,100})/);
  if (m) return m[1];
  m = u.match(/\/file\/d\/([A-Za-z0-9_-]{10,100})/);
  return m ? m[1] : '';
}

// 写真の表示用URL（Driveのサムネイル。拡大時は画面側で高解像度版に差し替える）
function drivePhotoUrl(fileId) {
  return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1200';
}

// 既存のEntriesシートに attachmentsJson 列の見出しが無ければ追加（setupSheetsの再実行不要）
function ensureEntriesAttachmentsHeader(sheet) {
  const cell = sheet.getRange(1, ENTRIES_COL.attachmentsJson);
  if (!cell.getValue()) cell.setValue('attachmentsJson');
}

// ==========================================================
// 限定共有アクション（v4）
// 指定した登録会員（閲覧者）だけが、許可された項目のみ閲覧できる。
// 非表示項目はサーバー側で取り除いてから返すため、通信にも含まれない。
// ==========================================================

function handleGetShareSettings(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const shares = readShareRows().filter(function (r) { return r.ownerEmail === session.email; })
    .map(toShareSettingResponse);
  return { success: true, shares: shares, shareLinkId: shareOwnerId(session.email) };
}

function toShareSettingResponse(r) {
  return {
    viewerEmail: r.viewerEmail,
    label: r.label,
    fields: r.fields,
    categories: r.categories,
    enabled: r.enabled,
    group: r.group,
    lastViewedAt: r.lastViewedAt,
  };
}

function handleSaveShareSettings(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const input = body.shares;
  if (!Array.isArray(input)) return { success: false, error: 'リクエストの形式が不正です' };
  if (input.length > SHARE_MAX_VIEWERS) {
    return { success: false, error: '共有できるのは最大' + SHARE_MAX_VIEWERS + '人までです' };
  }

  // 登録会員のメールアドレス一覧（存在確認用）
  const usersData = getSheet(SHEET_USERS).getDataRange().getValues();
  const memberSet = {};
  for (let i = 1; i < usersData.length; i++) {
    memberSet[normalizeEmail(usersData[i][USERS_COL.email - 1])] = true;
  }

  const seen = {};
  const list = [];
  for (let i = 0; i < input.length; i++) {
    const s = input[i] || {};
    const viewerEmail = normalizeEmail(String(s.viewerEmail || ''));
    if (!isValidEmail(viewerEmail)) return { success: false, error: 'メールアドレスの形式が正しくありません：' + viewerEmail };
    if (viewerEmail === session.email) return { success: false, error: '自分自身のメールアドレスは指定できません' };
    if (seen[viewerEmail]) return { success: false, error: '同じメールアドレスが重複しています：' + viewerEmail };
    if (!memberSet[viewerEmail]) {
      return { success: false, error: viewerEmail + ' は登録会員ではありません。相手の方に先に会員登録をお願いしてください。' };
    }
    seen[viewerEmail] = true;

    const fields = {};
    SHARE_FIELD_KEYS.forEach(function (k) { fields[k] = !!(s.fields && s.fields[k]); });
    const categories = (Array.isArray(s.categories) ? s.categories : []).filter(function (c) {
      return SHARE_CATEGORY_KEYS.indexOf(c) !== -1;
    });
    if (categories.length === 0) return { success: false, error: viewerEmail + ' に見せるカテゴリーを1つ以上選んでください' };

    const group = SHARE_GROUP_KEYS.indexOf(s.group) !== -1 ? s.group : 'other';
    const enabled = s.enabled === true; // 指定が無ければ非公開（デフォルト非公開）

    list.push({
      viewerEmail: viewerEmail,
      label: String(s.label || '').trim().slice(0, 30),
      fields: fields,
      categories: categories,
      enabled: enabled,
      group: group,
      lastViewedAt: '',
    });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sheet = getSharesSheet();
    const data = sheet.getRange(1, 1, sheet.getLastRow(), SHARES_HEADERS.length).getValues();
    const createdMap = {};
    const viewedMap = {};
    // 自分が共有元の行を下から削除（作成日時・最終閲覧日時は引き継ぐ）
    for (let i = data.length - 1; i >= 1; i--) {
      if (normalizeEmail(data[i][SHARES_COL.ownerEmail - 1]) === session.email) {
        const v = normalizeEmail(data[i][SHARES_COL.viewerEmail - 1]);
        createdMap[v] = data[i][SHARES_COL.createdAt - 1];
        viewedMap[v] = data[i][SHARES_COL.lastViewedAt - 1] || '';
        sheet.deleteRow(i + 1);
      }
    }
    const now = new Date();
    const rows = list.map(function (s) {
      s.lastViewedAt = toIsoOrEmpty(viewedMap[s.viewerEmail]);
      return [session.email, s.viewerEmail, s.label, JSON.stringify(s.fields), JSON.stringify(s.categories),
        createdMap[s.viewerEmail] || now, now, s.enabled, s.group, viewedMap[s.viewerEmail] || ''];
    });
    if (rows.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, SHARES_HEADERS.length).setValues(rows);
    }
  } finally {
    lock.releaseLock();
  }

  return { success: true, shares: list };
}

// 公開／非公開の即時切り替え（1人・グループ・全員をまとめて指定可）
// body.viewerEmails: 対象の閲覧者メールアドレス配列 / body.enabled: true=公開, false=非公開
function handleSetShareEnabled(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const targets = Array.isArray(body.viewerEmails) ? body.viewerEmails : [];
  if (targets.length === 0) return { success: false, error: '対象の閲覧者が指定されていません' };
  if (targets.length > SHARE_MAX_VIEWERS) return { success: false, error: 'リクエストの形式が不正です' };
  const targetSet = {};
  targets.forEach(function (t) { targetSet[normalizeEmail(String(t || ''))] = true; });
  const enabled = !!body.enabled;

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  let updated = 0;
  try {
    const sheet = getSharesSheet();
    const data = sheet.getRange(1, 1, sheet.getLastRow(), SHARES_HEADERS.length).getValues();
    const now = new Date();
    for (let i = 1; i < data.length; i++) {
      if (normalizeEmail(data[i][SHARES_COL.ownerEmail - 1]) !== session.email) continue;
      if (!targetSet[normalizeEmail(data[i][SHARES_COL.viewerEmail - 1])]) continue;
      sheet.getRange(i + 1, SHARES_COL.enabled).setValue(enabled);
      sheet.getRange(i + 1, SHARES_COL.updatedAt).setValue(now);
      updated++;
    }
  } finally {
    lock.releaseLock();
  }
  if (updated === 0) return { success: false, error: '対象の閲覧者が見つかりません。画面を開き直してください。' };

  const shares = readShareRows().filter(function (r) { return r.ownerEmail === session.email; })
    .map(toShareSettingResponse);
  return { success: true, updated: updated, shares: shares };
}

function handleListSharedWithMe(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  // 非公開（enabled=false）にされている共有は表示しない
  const mine = readShareRows().filter(function (r) { return r.viewerEmail === session.email && r.enabled; });
  if (mine.length === 0) return { success: true, items: [] };

  const nicknames = getNicknameMap();
  const entriesByOwner = groupEntriesByEmail();

  const items = mine
    .filter(function (r) { return nicknames[r.ownerEmail] !== undefined; }) // 退会等で存在しない会員は除外
    .map(function (r) {
      const entries = entriesByOwner[r.ownerEmail] || [];
      return {
        ownerId: shareOwnerId(r.ownerEmail),
        ownerNickname: nicknames[r.ownerEmail] || '',
        entryCount: entries.filter(function (e) { return r.categories.indexOf(e.category || 'general') !== -1; }).length,
      };
    });
  return { success: true, items: items };
}

// v4.9: BGM設定の検証（YouTubeの動画ID・再生リストID、https の音声URLのみ保存）
function sanitizeBgm(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const tracks = (Array.isArray(raw.tracks) ? raw.tracks : []).slice(0, BGM_MAX_TRACKS).map(function (t) {
    t = t || {};
    const out = {
      id: String(t.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || Utilities.getUuid().slice(0, 12),
      kind: String(t.kind || ''),
      title: String(t.title || '').slice(0, 100),
    };
    if (out.kind === 'youtube') {
      if (!/^[A-Za-z0-9_-]{11}$/.test(String(t.videoId || ''))) return null;
      out.videoId = String(t.videoId);
      out.music = !!t.music;
    } else if (out.kind === 'ytplaylist') {
      if (!/^[A-Za-z0-9_-]{10,64}$/.test(String(t.listId || ''))) return null;
      out.listId = String(t.listId);
      out.music = !!t.music;
    } else if (out.kind === 'audio') {
      const u = String(t.url || '');
      if (!/^https:\/\/[^\s"'<>]{5,500}$/.test(u)) return null;
      out.url = u;
    } else {
      return null;
    }
    return out;
  }).filter(function (t) { return !!t; });
  let volume = Number(raw.volume);
  if (!isFinite(volume)) volume = 50;
  return {
    tracks: tracks,
    shuffle: !!raw.shuffle,
    autoStart: !!raw.autoStart,
    share: !!raw.share,
    volume: Math.max(0, Math.min(100, Math.round(volume))),
  };
}

function handleGetSharedTimeline(body) {
  const session = requireSession(body.sessionToken);
  if (!session) return { success: false, error: 'セッションが無効です。再度ログインしてください。' };

  const ownerId = String(body.ownerId || '');
  const share = readShareRows().filter(function (r) {
    return r.viewerEmail === session.email && r.enabled && shareOwnerId(r.ownerEmail) === ownerId;
  })[0];
  if (!share) return { success: false, error: 'この年表は現在見られません（非公開になっているか、共有が解除された可能性があります）' };

  recordShareView(share);

  const usersSheet = getSheet(SHEET_USERS);
  const rowIdx = findUserRow(usersSheet, share.ownerEmail);
  if (rowIdx === -1) return { success: false, error: '年表が見つかりません' };
  const ownerRow = getUserRowValues(usersSheet, rowIdx);
  let p = {};
  try { p = JSON.parse(ownerRow.profileJson || '{}'); } catch (err) { p = {}; }

  const f = share.fields;
  const profile = {
    name: f.name ? (p.name || '') : '',
    birthYear: (f.birthday || f.age) ? (p.birthYear || '') : '',
    birthMonth: f.birthday ? (p.birthMonth || '') : '',
    birthDay: f.birthday ? (p.birthDay || '') : '',
  };

  const entries = listEntriesForEmail(share.ownerEmail)
    .filter(function (e) { return share.categories.indexOf(e.category || 'general') !== -1; })
    .map(function (e) {
      return {
        id: e.id,
        year: e.year,
        category: e.category || 'general',
        title: e.title,
        month: f.month ? (e.month || null) : null,
        memo: f.memo ? e.memo : '',
        photoUrl: f.photo ? e.photoUrl : '',
        photos: f.photo ? e.photos : [],
        videoUrl: f.video ? e.videoUrl : '',
        links: f.link ? e.links : [],
        files: f.pdf ? e.files : [],
      };
    });

  // v4.9: 持ち主が「共有相手にもBGMを流す」にしている場合だけBGMを返す
  const ownerBgm = sanitizeBgm(p.bgm);
  const bgm = (ownerBgm && ownerBgm.share && ownerBgm.tracks.length > 0)
    ? { tracks: ownerBgm.tracks, shuffle: ownerBgm.shuffle, autoStart: ownerBgm.autoStart, volume: ownerBgm.volume }
    : null;

  return { success: true, ownerNickname: ownerRow.nickname || '', fields: f, profile: profile, entries: entries, bgm: bgm };
}

// ---- 限定共有ユーティリティ ----

// Sharesシートを取得（無ければ自動作成するので setupSheets の再実行は不要）
function getSharesSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_SHARES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_SHARES);
    sheet.appendRow(SHARES_HEADERS);
    sheet.setFrozenRows(1);
  } else {
    ensureSharesHeaders(sheet);
  }
  return sheet;
}

// v4.3以前のSharesシートに enabled / group / lastViewedAt 列の見出しを追加
function ensureSharesHeaders(sheet) {
  if (sheet.getLastColumn() >= SHARES_HEADERS.length) return;
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(SHARES_HEADERS);
    sheet.setFrozenRows(1);
    return;
  }
  sheet.getRange(1, 1, 1, SHARES_HEADERS.length).setValues([SHARES_HEADERS]);
}

function readShareRows() {
  const sheet = getSharesSheet();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const data = sheet.getRange(1, 1, lastRow, SHARES_HEADERS.length).getValues();
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const ownerEmail = normalizeEmail(String(data[i][SHARES_COL.ownerEmail - 1] || ''));
    const viewerEmail = normalizeEmail(String(data[i][SHARES_COL.viewerEmail - 1] || ''));
    if (!ownerEmail || !viewerEmail) continue;
    let fields = {};
    let categories = [];
    try { fields = JSON.parse(data[i][SHARES_COL.fieldsJson - 1] || '{}'); } catch (err) { fields = {}; }
    try { categories = JSON.parse(data[i][SHARES_COL.categoriesJson - 1] || '[]'); } catch (err) { categories = []; }
    const safeFields = {};
    SHARE_FIELD_KEYS.forEach(function (k) { safeFields[k] = !!fields[k]; });
    const enabledRaw = data[i][SHARES_COL.enabled - 1];
    const groupRaw = String(data[i][SHARES_COL.group - 1] || '');
    rows.push({
      rowNumber: i + 1,
      ownerEmail: ownerEmail,
      viewerEmail: viewerEmail,
      label: String(data[i][SHARES_COL.label - 1] || ''),
      fields: safeFields,
      categories: Array.isArray(categories) ? categories : [],
      enabled: parseShareEnabled(enabledRaw),
      group: SHARE_GROUP_KEYS.indexOf(groupRaw) !== -1 ? groupRaw : 'other',
      lastViewedAt: toIsoOrEmpty(data[i][SHARES_COL.lastViewedAt - 1]),
    });
  }
  return rows;
}

// 空欄（v4.3以前のデータ）は公開中として扱う
function parseShareEnabled(v) {
  if (v === '' || v === null || v === undefined) return true;
  if (v === true || v === false) return v;
  return String(v).toUpperCase() !== 'FALSE';
}

function toIsoOrEmpty(v) {
  if (!v) return '';
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}

// 閲覧者が年表を開いた日時を記録（書き込み回数を抑えるため30分以内の再閲覧は記録しない）
function recordShareView(share) {
  try {
    const last = share.lastViewedAt ? new Date(share.lastViewedAt).getTime() : 0;
    const now = new Date();
    if (now.getTime() - last < SHARE_VIEW_LOG_INTERVAL_MS) return;
    const sheet = getSharesSheet();
    const row = share.rowNumber;
    // 行がずれていないか確認してから書き込む
    const vals = sheet.getRange(row, 1, 1, 2).getValues()[0];
    if (normalizeEmail(vals[0]) !== share.ownerEmail || normalizeEmail(vals[1]) !== share.viewerEmail) return;
    sheet.getRange(row, SHARES_COL.lastViewedAt).setValue(now);
  } catch (err) {
    console.error(err); // 記録に失敗しても閲覧自体は続ける
  }
}

// メールアドレスを推測されないよう、秘密の値を混ぜてハッシュ化した共有元ID
function shareOwnerId(email) {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SHARE_ID_SECRET');
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('SHARE_ID_SECRET', secret);
  }
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, secret + ':' + email, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('').slice(0, 32);
}

function getNicknameMap() {
  const data = getSheet(SHEET_USERS).getDataRange().getValues();
  const map = {};
  for (let i = 1; i < data.length; i++) {
    map[normalizeEmail(data[i][USERS_COL.email - 1])] = data[i][USERS_COL.nickname - 1] || '';
  }
  return map;
}

function groupEntriesByEmail() {
  const data = getSheet(SHEET_ENTRIES).getDataRange().getValues();
  const map = {};
  for (let i = 1; i < data.length; i++) {
    const email = normalizeEmail(data[i][ENTRIES_COL.email - 1]);
    if (!map[email]) map[email] = [];
    map[email].push({ category: data[i][ENTRIES_COL.category - 1] });
  }
  return map;
}

// ==========================================================
// セッション管理
// ==========================================================
function createSession(email) {
  const sheet = getSheet(SHEET_SESSIONS);
  const token = Utilities.getUuid();
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  sheet.appendRow([token, email, now, expires]);
  return token;
}

function getValidSession(token) {
  if (!token) return null;
  const sheet = getSheet(SHEET_SESSIONS);
  const data = sheet.getDataRange().getValues();
  const now = new Date();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === token) {
      const expires = new Date(data[i][3]);
      if (expires < now) return null;
      return { email: normalizeEmail(data[i][1]) };
    }
  }
  return null;
}

// getValidSession のエイリアス（意図を明確にするための命名）
function requireSession(token) {
  return getValidSession(token);
}

// ==========================================================
// ログイン失敗回数の制御（CacheService・簡易レートリミット）
// ==========================================================
function isLockedOut(key) {
  const cache = CacheService.getScriptCache();
  const count = Number(cache.get('fail_' + key) || 0);
  return count >= MAX_LOGIN_FAILS;
}

function registerLoginFail(key) {
  const cache = CacheService.getScriptCache();
  const cacheKey = 'fail_' + key;
  const count = Number(cache.get(cacheKey) || 0) + 1;
  cache.put(cacheKey, String(count), LOGIN_FAIL_LOCK_MINUTES * 60);
}

function clearLoginFail(key) {
  CacheService.getScriptCache().remove('fail_' + key);
}

// ==========================================================
// 同意ログ（利用規約・免責事項）
// ==========================================================
function logConsent(email, event) {
  const sheet = getSheet(SHEET_CONSENT);
  sheet.appendRow([email, new Date(), event, TERMS_VERSION]);
}

// ==========================================================
// パスワード・ユーティリティ
// ==========================================================
function hashPassword(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, password + salt);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function generateTempPassword() {
  // 紛らわしい文字（0/O, 1/l/I）を除いた文字集合からランダム生成
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let pw = '';
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) {
    pw += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return pw;
}

function validatePasswordStrength(password) {
  if (password.length < 8) return 'パスワードは8文字以上で設定してください';
  if (password.length > 100) return 'パスワードが長すぎます';
  return null;
}

// ==========================================================
// メール送信
// ==========================================================
function buildTempPasswordMailBody(nickname, tempPassword, reason) {
  const senderName = getSenderName();
  return [
    nickname + ' 様',
    '',
    '「人生の棚卸し年表」の' + reason + '処理を受け付けました。',
    '以下の仮パスワードでログインし、ログイン後に表示される画面から',
    '新しいパスワードへの変更をお願いいたします。',
    '',
    '仮パスワード： ' + tempPassword,
    '',
    'このメールに心当たりがない場合は、お手数ですが破棄してください。',
    '',
    '※本サービスは無料のボランティア運営です。',
    '※このメールは送信専用です。返信いただいてもご対応できません。',
    '',
    '— ' + senderName,
  ].join('\n');
}

function sendMail(to, subject, body) {
  MailApp.sendEmail({
    to: to,
    subject: subject,
    body: body,
    name: getSenderName(),
  });
}

function getSenderName() {
  return PropertiesService.getScriptProperties().getProperty('SENDER_NAME') || '人生の棚卸し年表';
}

// ==========================================================
// 汎用ユーティリティ
// ==========================================================
function normalizeEmail(email) {
  return (email || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getSheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error('シートが見つかりません: ' + name);
  return sheet;
}

function findUserRow(sheet, email) {
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (normalizeEmail(data[i][USERS_COL.email - 1]) === email) return i + 1; // 1-indexed row number
  }
  return -1;
}

function getUserRowValues(sheet, rowIdx) {
  const row = sheet.getRange(rowIdx, 1, 1, 9).getValues()[0];
  return {
    email: row[USERS_COL.email - 1],
    nickname: row[USERS_COL.nickname - 1],
    fullName: row[USERS_COL.fullName - 1],
    passwordHash: row[USERS_COL.passwordHash - 1],
    salt: row[USERS_COL.salt - 1],
    mustChangePassword: row[USERS_COL.mustChangePassword - 1],
    createdAt: row[USERS_COL.createdAt - 1],
    updatedAt: row[USERS_COL.updatedAt - 1],
    profileJson: row[USERS_COL.profileJson - 1],
  };
}

// ==========================================================
// 初期セットアップ（スクリプトエディタから一度だけ手動実行する）
// 既存運用中に再実行しても、不足しているシート・列を補うだけで
// 既存データは変更・削除しません。
// ==========================================================
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const usersHeaders = ['email', 'nickname', 'fullName', 'passwordHash', 'salt', 'mustChangePassword', 'createdAt', 'updatedAt', 'profileJson'];
  const sessionsHeaders = ['token', 'email', 'createdAt', 'expiresAt'];
  const consentHeaders = ['email', 'timestamp', 'event', 'termsVersion'];
  const entriesHeaders = ['id', 'email', 'year', 'month', 'title', 'category', 'memo', 'videoUrl', 'createdAt', 'updatedAt', 'photoUrl', 'attachmentsJson'];

  ensureSheetWithHeaders(ss, SHEET_USERS, usersHeaders);
  ensureSheetWithHeaders(ss, SHEET_SESSIONS, sessionsHeaders);
  ensureSheetWithHeaders(ss, SHEET_CONSENT, consentHeaders);
  ensureSheetWithHeaders(ss, SHEET_ENTRIES, entriesHeaders);
  ensureSheetWithHeaders(ss, SHEET_SHARES, SHARES_HEADERS);

  // v1で作成済みのUsersシートにprofileJson列が無い場合は追加する
  const usersSheet = ss.getSheetByName(SHEET_USERS);
  if (usersSheet.getLastColumn() < 9) {
    usersSheet.getRange(1, 9).setValue('profileJson');
  }

  // v2で作成済みのEntriesシートにphotoUrl列が無い場合は追加する
  const entriesSheet = ss.getSheetByName(SHEET_ENTRIES);
  if (entriesSheet.getLastColumn() < 11) {
    entriesSheet.getRange(1, 11).setValue('photoUrl');
  }
  ensureEntriesAttachmentsHeader(entriesSheet);
  ensureSharesHeaders(ss.getSheetByName(SHEET_SHARES));

  Logger.log('セットアップが完了しました。Users / Sessions / ConsentLog / Entries / Shares シートを確認してください。');
}

function ensureSheetWithHeaders(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
}

// ==========================================================
// 期限切れセッションの定期クリーンアップ（任意・トリガー設定推奨）
// トリガー: 編集メニュー→現在のプロジェクトのトリガー→毎日1回程度
// ==========================================================
function cleanupExpiredSessions() {
  const sheet = getSheet(SHEET_SESSIONS);
  const data = sheet.getDataRange().getValues();
  const now = new Date();
  for (let i = data.length - 1; i >= 1; i--) {
    if (new Date(data[i][3]) < now) sheet.deleteRow(i + 1);
  }
}
