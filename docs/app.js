import { config } from './config.js';
import { initialTasks } from './tasks.js';

const $ = id => document.getElementById(id);
const demo = !config.url && !config.publishableKey;
let api, user, mentor = false, rosterMissing = false, week = 1, lesson = 1;
let tasks = demo ? [...initialTasks] : [];
let submissions = [];
let lessonFiles = [];
let submissionFileHistory = [];
let lessonRelease = new Map();
let ctfSolves = [];
let ctfReady = false;
let viewer = false;
let studentPreview = false;
let students = demo ? [{ id: 'student-demo', display_name: 'Nümunə şagird' }] : [];
let openStudents = new Set();
let details = new Map();
let viewRequest = 0;
let signInReady = false;
let mustChangePassword = false;
const samples = new Map();
const materialFiles = new Map();
const taskFiles = new Map();
const extraFiles = new Map();
const draftAnswers = new Map();
const materialTypes = new Map([
  ['pdf', 'application/pdf'],
  ['ppt', 'application/vnd.ms-powerpoint'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['html', 'text/html'], ['htm', 'text/html']
]);
const submissionAccept = '.pdf,.jpg,.jpeg,.png,.doc,.docx';
const submissionTypes = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
function submissionFileType(file) {
  const type = submissionTypes[file.name.split('.').pop().toLowerCase()];
  return type && (!file.type || file.type === type || file.type === 'application/octet-stream') ? type : null;
}
const dateFormat = new Intl.DateTimeFormat('az-AZ', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Baku'
});

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, handler, className) {
  const node = element('button', text, className);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

function show(title, content, className = '') {
  $('modal-title').textContent = title;
  $('modal-body').replaceChildren(content);
  $('modal').className = className;
  if (!$('modal').open) $('modal').showModal();
}

function field(label, name, type = 'text', options = {}) {
  const wrapper = element('label', label);
  const input = element(type === 'textarea' ? 'textarea' : 'input');
  if (type !== 'textarea') input.type = type;
  input.name = name;
  Object.assign(input, options);
  wrapper.append(input);
  return wrapper;
}

function form(fields, action, onSubmit, closeDialog = true, disabled = false) {
  const node = element('form');
  const submit = element('button', action);
  submit.disabled = disabled;
  const status = element('p', '', 'form-error');
  status.setAttribute('role','alert');
  node.append(...fields, submit, status);
  node.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    status.textContent = '';
    try {
      await onSubmit(new FormData(node));
      if (closeDialog && node.isConnected) $('modal').close();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Əməliyyat alınmadı. Yenidən cəhd et.';
    } finally {
      submit.disabled = false;
    }
  };
  return node;
}

function check(result, message) {
  if (result.error) throw new Error(message);
  return result.data;
}

async function refresh() {
  const request = ++viewRequest;
  if (api) {
    const member = user && !rosterMissing && !mustChangePassword;
    const [detailResult, taskResult, submissionResult, rosterResult, fileResult, releaseResult, solveResult, readyResult, historyResult] = await Promise.all([
      api.from('site_details').select('*'),
      member ? api.from('tasks').select('*').order('created_at').order('id') : null,
      member ? api.from('submissions').select('*').order('submitted_at', { ascending: false }) : null,
      member && (mentor || viewer) ? api.rpc('portal_student_roster') : null,
      member ? api.from('lesson_extra_files').select('*').order('created_at').order('id') : null,
      member ? api.from('lesson_release').select('section,released') : null,
      member ? api.from('ctf_solves').select('student_id,flag_number,solved_at') : null,
      member ? api.rpc('ctf_ready') : null,
      member && (mentor || viewer) ? api.from('submission_file_history').select('*').order('uploaded_at', { ascending: false }) : null
    ]);
    if (request !== viewRequest) return;
    const rows = check(detailResult, 'Portal məlumatlarını yükləmək mümkün olmadı.');
    tasks = member ? check(taskResult, 'Tapşırıqları yükləmək mümkün olmadı.') : [];
    submissions = member ? check(submissionResult, 'Təqdimatları yükləmək mümkün olmadı.') : [];
    students = rosterResult ? check(rosterResult, 'Şagird siyahısı yüklənmədi.') : [];
    lessonFiles = fileResult ? check(fileResult, 'Əlavə dərs faylları yüklənmədi.') : [];
    lessonRelease = new Map((releaseResult ? check(releaseResult, 'Dərs görünüşü yüklənmədi.') : []).map(row => [row.section, row.released]));
    ctfSolves = solveResult ? check(solveResult, 'CTF nəticələri yüklənmədi.') : [];
    ctfReady = readyResult ? Boolean(check(readyResult, 'CTF məlumatları yüklənmədi.')) : false;
    submissionFileHistory = historyResult ? check(historyResult, 'Fayl tarixçəsi yüklənmədi.') : [];
    details = new Map(rows.map(row => [row.section, row]));
  }
  render();
}

function updateView() {
  refresh().catch(error => {
    const target = $('portal-layout').hidden ? 'login-status' : 'notice';
    $(target).textContent = error.message;
  });
}

async function loadAccount(sessionUser) {
  ++viewRequest;
  if (user?.id !== sessionUser?.id) {
    draftAnswers.clear();
    studentPreview = false;
  }
  user = sessionUser;
  tasks = [];
  submissions = [];
  lessonFiles = [];
  submissionFileHistory = [];
  lessonRelease.clear();
  ctfSolves = [];
  ctfReady = false;
  details.clear();
  mentor = false;
  viewer = false;
  openStudents.clear();
  rosterMissing = Boolean(sessionUser);
  mustChangePassword = false;
  if (sessionUser) {
    const member = check(await api.from('members').select('role,must_change_password').eq('id', sessionUser.id).maybeSingle(), 'Hesaba giriş yoxlanmadı.');
    if (user !== sessionUser) return;
    mentor = member?.role === 'mentor';
    viewer = member?.role === 'viewer';
    rosterMissing = !member;
    mustChangePassword = Boolean(member && !mentor && member.must_change_password);
  }
  await refresh();
}

function studentSubmission(taskId) {
  if (studentPreview) return undefined;
  return submissions.find(row => row.task_id === taskId && row.student_id === (demo ? 'student-demo' : user?.id));
}

function lessonDetails(weekNumber, lessonNumber) {
  const section = 'lesson-' + weekNumber + '-' + lessonNumber;
  const first = weekNumber === 1 && lessonNumber === 1;
  return {
    section,
    title: first ? 'Kibertəhlükəsizliyə giriş' : 'Dərs ' + lessonNumber,
    description: first ? 'İlk dərsin slaydlarına bax və mövzunu iki tapşırıqla möhkəmləndir.' : '',
    material_title: '', material_url: '', material_hidden: false,
    material_file_path: null, material_file_name: null,
    ...details.get(section)
  };
}

function materialUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function render() {
  const mentorView = mentor && !studentPreview;
  const reviewView = mentorView || viewer;
  $('student-preview').hidden = !mentor;
  $('student-preview').textContent = studentPreview ? 'Mentor panelinə qayıt' : 'Tələbə görünüşü';
  $('account').textContent = demo ? (mentor ? 'Şagird görünüşü' : 'Mentor görünüşü') : (user ? 'Çıxış' : 'Daxil ol');
  $('notice').textContent = studentPreview ? 'Tələbə görünüşü · sınaq rejimi' : demo
    ? 'Sınaq rejimi · Məlumatlar bu səhifə yenilənənədək saxlanılır. Yalnız nümunə məlumatlardan istifadə et.'
    : rosterMissing ? 'Bu hesab proqram siyahısında yoxdur. Mentorla əlaqə saxla.'
    : !user ? 'Tapşırıqları görmək və işini göndərmək üçün daxil ol.' : user.email;
  const portal = details.get('portal') || { title: 'Təcrübə portalı', subtitle: 'Kibertəhlükəsizlik' };
  $('portal-name').textContent = portal.title;
  $('program-name').textContent = portal.subtitle;
  document.title = [portal.subtitle, portal.title].filter(Boolean).join(' · ');
  const canViewPortal = demo || Boolean(user && !rosterMissing && !mustChangePassword);
  $('portal-layout').hidden = !canViewPortal;
  $('login-screen').hidden = canViewPortal;
  $('login-brand').textContent = document.title;
  if (!canViewPortal) renderSignIn();
  else $('login-form').replaceChildren();
  const info = lessonDetails(week, lesson);
  const isCtfLesson = week === 4 && lesson === 1;
  const ctfReleased = lessonRelease.get('lesson-4-1') === true;
  const hideCtf = isCtfLesson && !mentorView && !ctfReleased;
  $('lesson-release').hidden = !mentorView || !isCtfLesson;
  $('lesson-release').textContent = ctfReleased ? 'Şagirdlərdən gizlət' : 'Şagirdlərə göstər';
  $('ctf-configure').hidden = !mentorView || !isCtfLesson;
  $('ctf-panel').hidden = !isCtfLesson || hideCtf;
  if (!$('ctf-panel').hidden) renderCtf(mentorView);
  const external = info.material_hidden || hideCtf ? '' : materialUrl(info.material_url);
  const uploaded = !hideCtf && !info.material_hidden && Boolean(info.material_file_path);
  const slides = !info.material_hidden && !external && !uploaded && week === 1 && lesson === 1;
  const hasMaterial = Boolean(external || slides || uploaded);
  const lessonTasks = (weekNumber, lessonNumber) =>
    tasks.filter(task => task.week === weekNumber && task.lesson === lessonNumber &&
      (mentorView || ((weekNumber !== 4 || lessonNumber !== 1 || ctfReleased) && task.published !== false)));
  const current = lessonTasks(week, lesson);
  const select = (weekNumber, lessonNumber, focusId) => {
    openStudents.clear();
    week = weekNumber;
    lesson = lessonNumber;
    render();
    $(focusId)?.focus();
  };
  $('weeks').replaceChildren(...Array.from({ length: 6 }, (_, index) => {
    const number = index + 1;
    const id = 'week-' + number;
    const item = button(null, () => {
      if (week !== number) select(number, 1, id);
    }, 'week');
    item.id = id;
    item.setAttribute('aria-current', String(week === number));
    item.append(element('span', details.get(id)?.title || 'Həftə ' + number));
    const label = details.has(id) ? 'Həftə ' + number : '2 dərs';
    item.append(element('small', label));
    return item;
  }));
  $('lessons').replaceChildren(...[1, 2].map(number => {
    const id = 'lesson-' + number;
    const item = button(null, () => {
      if (lesson !== number) select(week, number, id);
    }, 'lesson-choice');
    item.id = id;
    item.setAttribute('aria-current', String(lesson === number));
    const lessonInfo = lessonDetails(week, number);
    const isHiddenCtf = week === 4 && number === 1 && !mentorView && !ctfReleased;
    item.append(element('span', isHiddenCtf ? 'Dərs 1' : lessonInfo.title));
    const count = lessonTasks(week, number).filter(task => task.published !== false).length;
    if (count) item.append(element('small', count + ' tapşırıq'));
    else if (!isHiddenCtf && !lessonInfo.material_hidden && (lessonInfo.material_file_path || materialUrl(lessonInfo.material_url) || (week === 1 && number === 1))) {
      item.append(element('small', 'Material'));
    }
    return item;
  }));
  $('breadcrumb').textContent = 'Həftə ' + week + ' / Dərs ' + lesson;
  $('week-label').textContent = 'HƏFTƏ ' + week + ' · DƏRS ' + lesson;
  $('heading').textContent = hideCtf ? 'Dərs 1' : info.title;
  $('intro').textContent = hideCtf ? '' : info.description;
  $('intro').hidden = hideCtf || !info.description;
  $('resource').hidden = !hasMaterial;
  $('material-title').textContent = info.material_title || (slides ? 'İnteraktiv slaydlar' : info.material_file_name || 'Dərs materialı');
  $('material-meta').textContent = slides ? '32 slayd' : uploaded ? info.material_file_name : 'Xarici keçid';
  $('material-meta').hidden = $('material-meta').textContent === $('material-title').textContent;
  $('open-lesson').hidden = !slides;
  $('material-link').hidden = !external;
  $('download-material').hidden = !uploaded;
  if (external) $('material-link').href = external;
  else $('material-link').removeAttribute('href');
  $('no-material').hidden = hasMaterial;
  const currentFiles = hideCtf ? [] : lessonFiles.filter(file => file.section === info.section);
  $('add-lesson-file').hidden = !mentorView;
  $('no-lesson-files').hidden = currentFiles.length > 0;
  $('lesson-files').replaceChildren(...currentFiles.map(file => lessonFileCard(file, mentorView)));
  $('editor').hidden = !mentorView;
  const completed = current.filter(task => studentSubmission(task.id)).length;
  $('progress-panel').hidden = reviewView || !current.length;
  $('progress').textContent = completed + ' / ' + current.length + ' təqdim edilib';
  $('meter').max = current.length || 1;
  $('meter').value = completed;
  $('tasks').replaceChildren(...(current.length ? current.map(taskCard) : isCtfLesson && !hideCtf ? [] : [
    element('p', !demo && !user ? 'Tapşırıqlar girişdən sonra görünür.' : 'Bu dərs üçün tapşırıq hələ paylaşılmayıb.', 'empty')
  ]));
  $('mentor').hidden = !reviewView;
  $('new-task').hidden = !mentorView;
  if (reviewView) {
    const shared = current.filter(task => task.published !== false);
    const rows = submissions.filter(row => shared.some(task => task.id === row.task_id));
    $('review-count').textContent = students.length + ' şagird · ' + rows.length + ' təqdimat';
    $('submissions').replaceChildren(...(students.length ? students.map(student => studentCard(student, shared, rows)) : [
      element('p', 'Şagird siyahısı boşdur.', 'empty')
    ]));
  } else {
    $('submissions').replaceChildren();
  }

}

function renderCtf(mentorView) {
  const cards = [];
  if (mentorView) {
    const status = element('article', null, 'card');
    status.style.marginBottom = '12px';
    status.append(element('p', (lessonRelease.get('lesson-4-1') ? 'Dərs tələbələrə görünür.' : 'Qaralama · dərs tələbələrdən gizlidir.') +
      (ctfReady ? ' İki flag təyin edilib.' : ' Flaglar hələ təyin edilməyib.')));
    if (students.length) {
      for (const student of students) {
        const count = ctfSolves.filter(row => row.student_id === student.id).length;
        status.append(element('p', student.display_name + ' · ' + count + ' / 2 flag'));
      }
    }
    cards.push(status);
  }
  if (!ctfReady && !mentorView && !studentPreview) {
    cards.push(element('p', 'Flag yoxlaması hələ hazır deyil.'));
  } else {
    for (const number of [1, 2]) {
      const card = element('article', null, 'card');
      card.style.marginBottom = '12px';
      card.append(element('h3', 'Tapşırıq ' + number + ' · Flag ' + number));
      card.append(element('p', 'Flagı tapın və aşağıda yoxlayın.'));
      cards.push(card);
      if (mentorView || viewer) continue;
      if (!studentPreview && ctfSolves.some(row => row.student_id === user?.id && row.flag_number === number)) {
        card.append(element('p', 'Düzgün ✓', 'tag'));
        continue;
      }
      const input = element('input');
      input.placeholder = 'Flag ' + number;
      input.setAttribute('aria-label', 'Flag ' + number);
      input.autocomplete = 'off';
      input.maxLength = 256;
      const result = element('p', '', 'form-error');
      result.setAttribute('role', 'status');
      const send = button('Yoxla', async () => {
        const value = input.value.trim();
        if (!value) { result.textContent = 'Flagı daxil edin.'; return; }
        send.disabled = true;
        try {
          const response = await api.rpc('ctf_submit', { number, candidate: value });
          if (response.error) { result.textContent = 'Yoxlama alınmadı. Bir az sonra yenidən yoxlayın.'; return; }
          if (response.data) { await refresh(); }
          else result.textContent = 'Flag düzgün deyil. Yenidən yoxlaya bilərsiniz.';
        } finally { send.disabled = false; }
      });
      if (studentPreview) {
        input.disabled = true;
        send.disabled = true;
      }
      card.append(input, send, result);
    }
  }
  $('ctf-panel').replaceChildren(...cards);
}

$('lesson-release').onclick = async () => {
  try {
    const released = lessonRelease.get('lesson-4-1') === true;
    check(await api.rpc('set_lesson_release', { section_name: 'lesson-4-1', make_visible: !released }), 'Dərsin görünüşü dəyişmədi.');
    await refresh();
  } catch (error) { $('notice').textContent = error.message; }
};

$('ctf-configure').onclick = () => show('CTF flaglarını təyin et', form([
  field('Flag 1', 'flag1', 'password', { required: true, maxLength: 256, autocomplete: 'new-password' }),
  field('Flag 2', 'flag2', 'password', { required: true, maxLength: 256, autocomplete: 'new-password' })
], 'Saxla', async data => {
  check(await api.rpc('ctf_configure', { flag1: data.get('flag1'), flag2: data.get('flag2') }), 'Flaglar saxlanmadı. Uğurlu təqdimatlardan sonra flagları dəyişmək olmur.');
  await refresh();
}));

function splitEmlQuestions(instructions) {
  const lines = instructions.trimEnd().split(/\r?\n/);
  const questions = lines.slice(-5);
  if (questions.length !== 5 || !questions.every((question, index) => question.startsWith((index + 1) + '. '))) {
    return null;
  }
  return { intro: lines.slice(0, -5).join('\n').trimEnd(), questions };
}

function taskCard(task) {
  const card = element('article', null, 'card');
  card.append(element('h3', task.title));
  if (task.eml_file) card.append(emlDownloadButton(task.eml_file));
  if (task.attachment_path) card.append(taskAttachmentButton(task));
  const row = studentSubmission(task.id);
  const canShowAnswerForm = !row && !viewer && (!mentor || studentPreview) && (demo || user);
  const exercise = task.eml_file && canShowAnswerForm ? splitEmlQuestions(task.instructions) : null;
  const instructions = exercise ? exercise.intro : task.instructions;
  if (instructions) card.append(element('p', instructions));
  if (row && !mentor && !viewer) {
    card.append(element('span', 'Təqdim edilib · ' + dateFormat.format(new Date(row.submitted_at)), 'tag'));
    if (row.answer) card.append(element('p', row.answer));
    if (row.file_name) card.append(attachmentButton(row));
    card.append(button(row.file_path ? 'Faylı dəyiş' : 'Fayl əlavə et', () => replaceSubmissionFile(row), 'quiet'));
    if (row.file_path) card.append(button('Faylı sil', () => removeSubmissionFile(row), 'quiet'));
    if (row.feedback) card.append(element('strong', 'Mentor rəyi'), element('p', row.feedback));
  } else if (mentor && !studentPreview) {
    if (task.published === false) card.append(element('span', 'Qaralama · yalnız mentor görür', 'draft-tag'));
    card.append(button('Redaktə et', () => taskEditor(task), 'quiet'));
  } else if (!viewer && (demo || user)) {
    if (task.eml_file) {
      card.append(submissionForm(task, true, studentPreview, exercise?.questions));
    } else {
      const answerButton = button('Cavab göndər', () => show(task.title, submissionForm(task)));
      answerButton.disabled = studentPreview;
      card.append(answerButton);
    }
  }
  return card;
}

function submissionForm(task, inline = false, preview = false, questions = null) {
  const prompts = questions || [inline ? 'Bu məktuba cavabınız' : 'Cavab'];
  const names = questions ? questions.map((_, index) => 'answer-' + (index + 1)) : ['answer'];
  const saved = inline && !preview ? draftAnswers.get(task.id) : null;
  const fields = prompts.map((prompt, index) => {
    const name = names[index];
    const answerField = field(prompt, name, 'textarea', {
      maxLength: 6000, required: inline, disabled: preview, value: saved?.[name] || ''
    });
    if (inline && !preview) {
      const input = answerField.firstElementChild;
      input.addEventListener('input', () => {
        draftAnswers.set(task.id, { ...draftAnswers.get(task.id), [name]: input.value });
      });
    }
    return answerField;
  });
  fields.push(field('Fayl · PDF, JPG, PNG, DOC və DOCX · maksimum 10 MB', 'file', 'file', { accept: submissionAccept, disabled: preview }));
  return form(fields, 'Təqdim et', async data => {
    const answers = names.map(name => (data.get(name) || '').trim());
    if (questions && answers.some(answer => !answer)) throw new Error('Beş sualın hamısına cavab yazın.');
    const answer = questions
      ? answers.map((text, index) => (index + 1) + '. ' + text).join('\n\n')
      : answers[0];
    if (answer.length > 6000) throw new Error('Cavabların ümumi uzunluğu 6000 simvoldan çox olmamalıdır.');
    const file = data.get('file');
    if (!answer && !file?.size) throw new Error(inline ? 'Bu məktuba cavab yazın.' : 'Cavab yaz və ya fayl seç.');
    if (file?.size && (!submissionFileType(file) || file.size > 10 * 1024 * 1024 || file.name.length > 255)) {
      throw new Error('PDF, JPG, PNG, DOC və ya DOCX seç. Faylın ölçüsü 10 MB-dan çox olmamalıdır.');
    }
    const id = crypto.randomUUID();
    const studentId = demo ? 'student-demo' : user.id;
    const path = file?.size ? studentId + '/' + id : null;
    const row = { id, task_id: task.id, student_id: studentId, answer, file_path: path, file_name: path ? file.name : null };
    if (demo) {
      if (studentSubmission(task.id)) throw new Error('Bu tapşırıq artıq təqdim edilib.');
      if (path) samples.set(path, file);
      submissions.unshift({ ...row, student_email: 'numune@example.com', submitted_at: new Date().toISOString() });
    } else {
      if (path) check(await api.storage.from('internship-files').upload(path, file, { contentType: submissionFileType(file) }), 'Fayl yüklənmədi.');
      const result = await api.from('submissions').insert(row).select().single();
      if (result.error) {
        // A timed-out request may have committed. The storage policy protects referenced files.
        if (path) await api.storage.from('internship-files').remove([path]);
        updateView();
        throw new Error('Təqdimatı təsdiqləmək mümkün olmadı. Əvvəlcə tapşırığın vəziyyətini yoxla.');
      }
      submissions = [result.data, ...submissions.filter(item => item.id !== id)];
    }
    draftAnswers.delete(task.id);
    render();
  }, !inline, preview);
}

function replaceSubmissionFile(row) {
  show('Faylı yüklə', form([
    field('Fayl · PDF, JPG, PNG, DOC və DOCX · maksimum 10 MB', 'file', 'file', { accept: submissionAccept, required: true })
  ], 'Yüklə', async data => {
    const file = data.get('file');
    if (!file?.size || !submissionFileType(file) || file.size > 10 * 1024 * 1024 || file.name.length > 255) {
      throw new Error('PDF, JPG, PNG, DOC və ya DOCX seç. Faylın ölçüsü 10 MB-dan çox olmamalıdır.');
    }
    const path = (demo ? 'student-demo' : user.id) + '/' + crypto.randomUUID();
    if (demo) {
      samples.set(path, file);
      row.file_path = path;
      row.file_name = file.name;
      render();
      return;
    }
    check(await api.storage.from('internship-files').upload(path, file, { contentType: submissionFileType(file) }), 'Fayl yüklənmədi.');
    const result = await api.rpc('replace_submission_file', { submission_id: row.id, new_path: path, new_name: file.name });
    if (result.error) {
      // Referenced and archived files are protected if the request committed but timed out.
      await api.storage.from('internship-files').remove([path]);
      await refresh();
      throw new Error('Faylı dəyişmək mümkün olmadı. Təqdimatın vəziyyətini yoxla.');
    }
    await refresh();
  }));
}

function removeSubmissionFile(row) {
  show('Faylı sil', form([
    element('p', '“' + row.file_name + '” faylını təqdimatından silmək istəyirsən?')
  ], 'Faylı sil', async () => {
    if (demo) { row.file_path = null; row.file_name = null; render(); return; }
    check(await api.rpc('replace_submission_file', { submission_id: row.id, new_path: null, new_name: null }), 'Fayl silinmədi.');
    await refresh();
  }));
}

function taskAttachmentButton(task) {
  const control = button('Faylı endir · ' + task.attachment_name, async () => {
    control.disabled = true;
    try {
      const file = demo ? taskFiles.get(task.attachment_path) : check(
        await api.storage.from('task-attachments').download(task.attachment_path), 'Fayl endirilmədi.'
      );
      if (!file) throw new Error('Fayl tapılmadı.');
      downloadFile(new Blob([file], { type: 'application/octet-stream' }), task.attachment_name);
    } catch {
      $('notice').textContent = 'Tapşırıq faylını endirmək mümkün olmadı.';
    } finally {
      control.disabled = false;
    }
  }, 'quiet');
  return control;
}

async function cleanupTaskFile(path) {
  if (api) await api.storage.from('task-attachments').remove([path]);
  else taskFiles.delete(path);
}

function emlDownloadButton(filename) {
  const control = button('.eml faylını endir · ' + filename, async () => {
    control.disabled = true;
    try {
      const file = check(await api.storage.from('task-eml-files').download(filename), 'Məktub faylı endirilmədi.');
      downloadFile(new Blob([file], { type: 'application/octet-stream' }), filename);
    } catch (error) {
      $('notice').textContent = error.message || 'Məktub faylı endirilmədi.';
    } finally {
      control.disabled = false;
    }
  }, 'quiet');
  return control;
}

function downloadFile(file, name) {
  const href = URL.createObjectURL(file);
  const link = element('a');
  link.href = href;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}

$('download-material').onclick = async () => {
  const info = lessonDetails(week, lesson);
  if (!info.material_file_path || info.material_hidden) return;
  const control = $('download-material');
  control.disabled = true;
  try {
    const file = api
      ? check(await api.storage.from('lesson-materials').download(info.material_file_path), 'Fayl endirilmədi.')
      : materialFiles.get(info.material_file_path);
    downloadFile(file, info.material_file_name);
  } catch {
    $('notice').textContent = 'Materialı endirmək mümkün olmadı.';
  } finally {
    control.disabled = false;
  }
};


function lessonFileCard(row, canEdit) {
  const card = element('div', null, 'extra-file');
  const name = element('p', row.file_name);
  const download = button('Endir', async () => {
    download.disabled = true;
    try {
      const file = demo ? extraFiles.get(row.id) : check(
        await api.storage.from('lesson-extra-files').download(row.id), 'Fayl endirilmədi.'
      );
      if (!file) throw new Error('Fayl tapılmadı.');
      downloadFile(new Blob([file], { type: 'application/octet-stream' }), row.file_name);
    } catch (error) { $('notice').textContent = error.message || 'Fayl endirilmədi.'; }
    finally { download.disabled = false; }
  }, 'quiet');
  card.append(name, download);
  if (canEdit) card.append(button('Sil', () => {
    show('Faylı dərsdən sil', form([
      element('p', '“' + row.file_name + '” faylını bu dərsdən silmək istəyirsən?')
    ], 'Faylı sil', async () => {
      if (api) check(await api.from('lesson_extra_files').delete().eq('id', row.id), 'Fayl silinmədi.');
      lessonFiles = lessonFiles.filter(item => item.id !== row.id);
      if (api) await api.storage.from('lesson-extra-files').remove([row.id]);
      else extraFiles.delete(row.id);
      render();
    }));
  }, 'quiet'));
  return card;
}

$('add-lesson-file').onclick = () => {
  const section = lessonDetails(week, lesson).section;
  const fileField = field('Faylları seç · hər biri maksimum 20 MB', 'files', 'file', { required: true, multiple: true });
  show('Əlavə dərs faylları', form([fileField], 'Yüklə', async data => {
    const files = data.getAll('files');
    if (!files.length || files.some(file => !file.size || file.size > 20 * 1024 * 1024 || file.name.length > 255)) {
      throw new Error('Faylları seç. Hər fayl maksimum 20 MB, fayl adı isə 255 simvol ola bilər.');
    }
    const failed = [];
    let added = 0;
    for (const file of files) {
      const row = { id: crypto.randomUUID(), section, file_name: file.name };
      try {
        if (api) {
          check(await api.storage.from('lesson-extra-files').upload(row.id, file, {
            contentType: 'application/octet-stream'
          }), 'Fayl yüklənmədi.');
          try {
            check(await api.from('lesson_extra_files').insert(row), 'Fayl dərsə əlavə edilmədi.');
          } catch (error) {
            // Storage only removes unreferenced objects if an insert succeeded despite a timeout.
            await api.storage.from('lesson-extra-files').remove([row.id]);
            throw error;
          }
        } else extraFiles.set(row.id, file);
        lessonFiles.push(row);
        added++;
      } catch {
        failed.push(file.name);
      }
    }
    ++viewRequest;
    render();
    if (failed.length) {
      fileField.firstElementChild.value = '';
      throw new Error((added ? added + ' fayl əlavə edildi. ' : '') +
        'Yüklənmədi: ' + failed.join(', ') + '. Yalnız bu faylları yenidən seçib cəhd edə bilərsən.');
    }
  }));
};

function attachmentButton(row) {
  const node = button('Faylı endir · ' + row.file_name, async () => {
    node.disabled = true;
    try {
      const file = demo ? samples.get(row.file_path) : check(
        await api.storage.from('internship-files').download(row.file_path), 'Faylı endirmək mümkün olmadı.'
      );
      downloadFile(file, row.file_name);
    } catch {
      $('notice').textContent = 'Faylı endirmək mümkün olmadı.';
    } finally {
      node.disabled = false;
    }
  }, 'quiet');
  return node;
}

function studentCard(student, current, rows) {
  const card = element('details', null, 'student-card');
  const submitted = new Map(rows.filter(row => row.student_id === student.id).map(row => [row.task_id, row]));
  const summary = element('summary');
  summary.append(
    element('span', student.display_name),
    element('span', submitted.size + ' / ' + current.length, 'student-count')
  );
  card.open = openStudents.has(student.id);
  card.addEventListener('toggle', () => {
    if (card.open) openStudents.add(student.id);
    else openStudents.delete(student.id);
  });
  const contents = element('div', null, 'student-answers');
  contents.append(...(current.length ? current.map(task => {
    const row = submitted.get(task.id);
    if (row) return reviewCard(row, task.title);
    const empty = element('article', null, 'card');
    empty.append(element('h3', task.title), element('p', 'Təqdim edilməyib'));
    return empty;
  }) : [element('p', 'Bu dərsdə tapşırıq yoxdur.')]));
  card.append(summary, contents);
  return card;
}

function reviewCard(row, title) {
  const card = element('article', null, 'card');
  card.append(
    element('h3', title),
    element('p', row.student_email + ' · ' + dateFormat.format(new Date(row.submitted_at))),
    element('p', row.answer || (row.file_path ? 'Fayl əlavə olunub.' : 'Fayl təqdimatdan silinib.'))
  );
  if (row.file_name) card.append(attachmentButton(row));
  const previousFiles = submissionFileHistory.filter(file => file.submission_id === row.id && file.file_path !== row.file_path);
  if (previousFiles.length) {
    card.append(element('strong', 'Əvvəlki fayllar'));
    for (const file of previousFiles) card.append(attachmentButton(file));
  }
  if (row.feedback) card.append(element('strong', 'Mentor rəyi'), element('p', row.feedback));
  if (mentor) card.append(button(row.feedback ? 'Rəyi redaktə et' : 'Rəy yaz', () => {
    show('Mentor rəyi', form([
      field('Rəy', 'feedback', 'textarea', { value: row.feedback || '', required: true, maxLength: 4000 })
    ], 'Rəyi saxla', async data => {
      const feedback = data.get('feedback').trim();
      if (!feedback) throw new Error('Rəy yaz.');
      if (api) check(await api.rpc('review_submission', { submission_id: row.id, note: feedback }), 'Rəy saxlanmadı.');
      row.feedback = feedback;
      render();
    }));
  }));
  return card;
}

async function saveLessonFile(row, data, existing) {
  const file = data.get('material_file');
  const remove = data.get('remove_material_file') === 'on';
  if (file?.size && row.material_url) throw new Error('Bir material seç: fayl və ya keçid.');
  if (file?.size) {
    const extension = file.name.split('.').pop().toLowerCase();
    const type = materialTypes.get(extension);
    if (!type || file.size > 20 * 1024 * 1024 || file.name.length > 255) {
      throw new Error('PDF, PPT, PPTX və ya HTML faylı seç. Maksimum ölçü 20 MB-dır.');
    }
    const path = crypto.randomUUID() + '.' + (extension === 'htm' ? 'html' : extension);
    if (api) {
      check(await api.storage.from('lesson-materials').upload(path, file, { contentType: type }), 'Fayl yüklənmədi. Yenidən cəhd et.');
    } else {
      materialFiles.set(path, file);
    }
    row.material_file_path = path;
    row.material_file_name = file.name;
    return path;
  }
  const keep = !remove && !row.material_url;
  row.material_file_path = keep ? existing.material_file_path : null;
  row.material_file_name = keep ? existing.material_file_name : null;
  return null;
}

async function cleanupMaterial(path) {
  if (api) await api.storage.from('lesson-materials').remove([path]);
  else materialFiles.delete(path);
}

function saveDetails(section, fields, existing) {
  return async data => {
    const row = { section };
    for (const name of fields) row[name] = data.get(name).trim();
    if (!row.title) throw new Error('Adı daxil et.');
    let uploadedPath = null;
    if (existing) {
      row.material_hidden = data.get('material_hidden') === 'on';
      if (row.material_url && !materialUrl(row.material_url)) {
        throw new Error('Material üçün düzgün HTTPS keçidi daxil et.');
      }
      uploadedPath = await saveLessonFile(row, data, existing);
    }
    try {
      if (api) {
        check(await api.from('site_details').upsert(row).select().single(), 'Dəyişikliklər saxlanmadı.');
      }
    } catch (error) {
      if (uploadedPath) await cleanupMaterial(uploadedPath).catch(() => {});
      throw error;
    }
    ++viewRequest;
    details.set(section, row);
    render();
  };
}

function titleField(label, value) {
  return field(label, 'title', 'text', { value, required: true, maxLength: 120 });
}

$('edit-portal').onclick = () => {
  const portal = details.get('portal') || { title: 'Təcrübə portalı', subtitle: 'Kibertəhlükəsizlik' };
  show('Portal ayarları', form([
    titleField('Portalın adı', portal.title),
    field('Proqramın adı', 'subtitle', 'text', { value: portal.subtitle, maxLength: 120 })
  ], 'Saxla', saveDetails('portal', ['title', 'subtitle'])));
};

$('edit-week').onclick = () => {
  const section = 'week-' + week;
  show('Həftə ' + week + ' · Redaktə', form([
    titleField('Həftənin adı', details.get(section)?.title || 'Həftə ' + week)
  ], 'Saxla', saveDetails(section, ['title'])));
};

$('edit-lesson').onclick = () => {
  const info = lessonDetails(week, lesson);
  const hideMaterial = field('Materialı gizlət', 'material_hidden', 'checkbox', { checked: info.material_hidden });
  hideMaterial.className = 'checkbox';
  const removeFile = field('Faylı dərsdən çıxar', 'remove_material_file', 'checkbox');
  removeFile.className = 'checkbox';
  removeFile.hidden = !info.material_file_path;
  const fileLabel = 'Slayd faylı · PDF, PPT, PPTX, HTML · 20 MB';
  const urlInput = field('Materialın HTTPS keçidi', 'material_url', 'url', { value: info.material_url, maxLength: 2000 });
  const fileInput = field(fileLabel, 'material_file', 'file', { accept: '.pdf,.ppt,.pptx,.html,.htm' });
  fileInput.firstElementChild.onchange = () => {
    if (fileInput.firstElementChild.files.length) urlInput.firstElementChild.value = '';
  };
  show('Həftə ' + week + ' · Dərs ' + lesson + ' · Redaktə', form([
    titleField('Dərsin adı', info.title),
    field('Dərsin təsviri', 'description', 'textarea', { value: info.description, maxLength: 2400 }),
    field('Materialın adı', 'material_title', 'text', { value: info.material_title, maxLength: 120 }),
    urlInput,
    fileInput,
    ...(info.material_file_name ? [element('p', 'Hazırkı fayl: ' + info.material_file_name)] : []),
    removeFile,
    hideMaterial
  ], 'Saxla', saveDetails(info.section, ['title', 'description', 'material_title', 'material_url'], info)));
};

function taskEditor(existing) {
  const selectedWeek = week;
  const selectedLesson = lesson;
  const action = existing ? 'Tapşırığı redaktə et' : 'Yeni tapşırıq';
  const visibility = field('Şagirdlərə göstər', 'published', 'checkbox', { checked: Boolean(existing && existing.published !== false) });
  visibility.className = 'checkbox';
  const removeFile = field('Faylı tapşırıqdan çıxar', 'remove_attachment', 'checkbox');
  removeFile.className = 'checkbox';
  show('Həftə ' + selectedWeek + ' · Dərs ' + selectedLesson + ' · ' + action, form([
    titleField('Başlıq', existing?.title || ''),
    field('Təlimat', 'instructions', 'textarea', { value: existing?.instructions || '', required: true, maxLength: 4000 }),
    field('Tapşırıq faylı · maksimum 20 MB', 'attachment', 'file'),
    ...(existing?.attachment_name ? [element('p', 'Hazırkı fayl: ' + existing.attachment_name), removeFile] : []),
    visibility
  ], 'Saxla', async data => {
    const title = data.get('title').trim();
    const instructions = data.get('instructions').trim();
    if (!title || !instructions) throw new Error('Başlıq və təlimatı doldur.');
    const published = data.get('published') === 'on';
    const file = data.get('attachment');
    if (file?.name && !file.size) throw new Error('Boş fayl əlavə etmək mümkün deyil.');
    if (file?.size > 20 * 1024 * 1024 || file?.name?.length > 255) {
      throw new Error('Fayl 20 MB-dan, adı isə 255 simvoldan çox olmamalıdır.');
    }
    const uploadedPath = file?.size ? crypto.randomUUID() : null;
    if (uploadedPath) {
      if (api) check(await api.storage.from('task-attachments').upload(uploadedPath, file, {
        contentType: 'application/octet-stream'
      }), 'Fayl yüklənmədi. Yenidən cəhd et.');
      else taskFiles.set(uploadedPath, file);
    }
    const remove = data.get('remove_attachment') === 'on';
    const changes = { title, instructions, published };
    if (uploadedPath || remove) {
      changes.attachment_path = uploadedPath;
      changes.attachment_name = uploadedPath ? file.name : null;
    }
    try {
      if (existing) {
        if (api) check(await api.from('tasks').update(changes).eq('id', existing.id).select().single(), 'Tapşırıq yenilənmədi.');
        ++viewRequest;
        tasks = tasks.map(task => task.id === existing.id ? { ...task, ...changes } : task);
      } else {
        const task = { id: crypto.randomUUID(), week: selectedWeek, lesson: selectedLesson, ...changes };
        if (api) check(await api.from('tasks').insert(task), 'Tapşırıq paylaşılmadı.');
        ++viewRequest;
        tasks.push(task);
      }
    } catch (error) {
      // The storage policy prevents deleting a file if an uncertain request committed.
      if (uploadedPath) await cleanupTaskFile(uploadedPath).catch(() => {});
      updateView();
      throw error;
    }
    if (existing?.attachment_path && (uploadedPath || remove)) {
      await cleanupTaskFile(existing.attachment_path).catch(() => {});
    }
    render();
  }));
}

$('new-task').onclick = () => taskEditor();
async function signOut() {
  check(await api.auth.signOut(), 'Hesabdan çıxmaq mümkün olmadı.');
  await loadAccount(null);
}

function signOutButton() {
  return button('Çıxış', async () => {
    try {
      await signOut();
    } catch (error) {
      $('login-status').textContent = error.message;
    }
  }, 'quiet');
}

function renderSignIn() {
  const container = $('login-form');
  $('login-title').textContent = mustChangePassword ? 'Müvəqqəti parolu dəyiş' : 'Portala daxil ol';
  if (mustChangePassword) {
    if (container.firstElementChild?.id === 'password-change-form') return;
    $('login-status').textContent = 'Dərslərə keçmək üçün yeni parol seç. Parol ən azı 12 simvol olmalıdır.';
    const change = form([
      field('Yeni parol', 'password', 'password', { required: true, minLength: 12, autocomplete: 'new-password' }),
      field('Yeni parolu təsdiqlə', 'confirmation', 'password', { required: true, minLength: 12, autocomplete: 'new-password' })
    ], 'Parolu dəyiş', async data => {
      const password = data.get('password');
      if (password !== data.get('confirmation')) throw new Error('Parollar eyni olmalıdır.');
      if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
        throw new Error('Parol ən azı 12 simvol və ən çoxu 72 bayt olmalıdır.');
      }
      const result = await api.auth.updateUser({ password });
      if (result.error?.code === 'same_password') throw new Error('Müvəqqəti paroldan fərqli parol seç.');
      const updated = check(result, 'Parol dəyişmədi. Yeni parol seç və yenidən cəhd et.');
      await loadAccount(updated.user);
      if (mustChangePassword) throw new Error('Parol yeniləndi, amma giriş hələ təsdiqlənməyib. Yenidən daxil ol.');
    }, false);
    change.id = 'password-change-form';
    container.replaceChildren(change, signOutButton());
    return;
  }
  if (rosterMissing) {
    $('login-status').textContent = 'Bu hesab proqram siyahısında yoxdur. Mentorla əlaqə saxla.';
    container.replaceChildren(signOutButton());
    return;
  }
  if (!signInReady) return;
  if (container.firstElementChild?.id === 'email-sign-in-form') return;
  $('login-status').textContent = '';
  const login = form([
    field('E-poçt', 'email', 'email', { required: true, autocomplete: 'username' }),
    field('Parol', 'password', 'password', { required: true, autocomplete: 'current-password' })
  ], 'Daxil ol', async data => {
    const result = check(await api.auth.signInWithPassword({
      email: data.get('email').trim(), password: data.get('password')
    }), 'Giriş alınmadı. E-poçt və parolu yoxla.');
    await loadAccount(result.user);
  }, false);
  login.id = 'email-sign-in-form';
  container.replaceChildren(login);
}

$('student-preview').onclick = () => {
  if (!mentor) return;
  if ($('modal').open) $('modal').close();
  studentPreview = !studentPreview;
  render();
};

$('account').onclick = async () => {
  if (demo) {
    studentPreview = false;
    mentor = !mentor;
    render();
    return;
  }
  try {
    await signOut();
  } catch (error) {
    $('notice').textContent = error.message;
  }
};

$('open-lesson').onclick = () => {
  const frame = element('iframe');
  const info = lessonDetails(week, lesson);
  frame.title = info.material_title || info.title;
  frame.setAttribute('sandbox', 'allow-scripts allow-presentation');
  frame.setAttribute('allowfullscreen', '');
  frame.src = './materials/day-01.html';
  show(frame.title, frame, 'lesson');
};
$('close').onclick = () => $('modal').close();
$('modal').addEventListener('close', () => $('modal-body').replaceChildren());
render();
if (!demo) {
  try {
    $('account').disabled = true;
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.93.3/+esm');
    api = createClient(config.url, config.publishableKey);
    const { session } = check(await api.auth.getSession(), 'Giriş vəziyyəti yoxlanmadı.');
    await loadAccount(session?.user || null);
    signInReady = true;
    render();
    window.addEventListener('focus', updateView);
  } catch {
    $('login-status').textContent = 'Portalın bağlantısı qurulmadı. Səhifəni yenilə və yenidən cəhd et.';
  } finally {
    $('account').disabled = false;
  }
}
