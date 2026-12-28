/* LeseBrücke V5.1 Progressive Sequential Exercise Engine
   - Flows smoothly downward: Comprehension -> Grammar Lab -> Context Transfer
   - Automatically reveals the next section right below when the last question of the current section is answered
   - Automatically marks story as Completed/Read + celebratory banner & chime upon finishing all exercises */
window.LBQuiz = (function () {
  let activeStory = null;
  const manualUnlockedStages = {}; // { [storyId]: Set<number> } for optional early skip

  const esc = (str) => window.LBUtils.esc(str);

  const shuffle = (arr) => window.LBUtils.shuffle(arr);

  function getSavedMap() {
    return activeStory ? window.LBStorage.getStoryQuizAnswers(activeStory.id) : {};
  }

  function getStagesList(story) {
    const ex = (story && story.exercises) || {};
    const stages = [];
    if ((ex.comprehension || []).length) {
      stages.push({ id: "comprehension", prefix: "comp", title: "1. فهم المعنى", items: ex.comprehension });
    }
    if ((ex.grammar || []).length) {
      stages.push({ id: "grammar", prefix: "gram", title: "2. مختبر القواعد", items: ex.grammar });
    }
    if ((ex.transfer || []).length) {
      stages.push({ id: "transfer", prefix: "trans", title: "3. نقل الكلمات لسياق جديد", items: ex.transfer });
    }
    return stages;
  }

  function getQuestionKey(stage, item, idx) {
    if (stage.id === "grammar" && item.type === "order") return `gram-order-${idx}`;
    return `${stage.prefix}-${idx}`;
  }

  function isStageComplete(stage, savedMap) {
    return stage.items.every((item, idx) => !!savedMap[getQuestionKey(stage, item, idx)]);
  }

  function countStageAnswered(stage, savedMap) {
    return stage.items.filter((item, idx) => !!savedMap[getQuestionKey(stage, item, idx)]).length;
  }

  function countTotalCorrect(stages, savedMap) {
    let ok = 0;
    let total = 0;
    stages.forEach((st) => {
      st.items.forEach((item, idx) => {
        total++;
        const rec = savedMap[getQuestionKey(st, item, idx)];
        if (rec && rec.isOk) ok++;
      });
    });
    return { ok, total };
  }

  function getUnlockedCount(story, stages, savedMap) {
    const manualSet = manualUnlockedStages[story.id] || new Set();
    let unlocked = 1;
    for (let i = 0; i < stages.length - 1; i++) {
      if (isStageComplete(stages[i], savedMap) || manualSet.has(i + 1)) {
        unlocked = Math.max(unlocked, i + 2);
      } else {
        break;
      }
    }
    return Math.min(stages.length, unlocked);
  }

  function renderMcqCard(item, key, tag, saved) {
    const qDe = item.qDe || item.promptDe || "";
    const qAr = item.qAr || item.promptAr || "";

    return `
      <div class="quiz-card" data-qkey="${key}">
        ${tag ? `<span class="quiz-tag">${esc(tag)}</span>` : ""}
        <p class="quiz-q-de">${esc(qDe)}</p>
        <p class="quiz-q-ar">${esc(qAr)}</p>
        <div class="quiz-choices">
          ${(item.options || []).map((opt, i) => {
            let cls = "quiz-choice-btn";
            if (saved) {
              if (i === item.correctIndex) cls += " correct";
              else if (i === saved.chosen) cls += " wrong";
            }
            return `<button class="${cls}" data-opt-idx="${i}" ${saved ? "disabled" : ""}>${esc(opt)}</button>`;
          }).join("")}
        </div>
        <div class="quiz-feedback ${saved ? (saved.isOk ? "show ok" : "show err") : ""}">${saved ? ((saved.isOk ? "✓ " : "✕ ") + esc(item.explanationAr || "")) : ""}</div>
      </div>
    `;
  }

  function renderOrderCard(item, idx, key, saved) {
    const shuffled = shuffle(item.tokens);
    const solvedOk = !!(saved && saved.isOk);
    return `
      <div class="quiz-card" data-qkey="${key}" data-order-idx="${idx}">
        <span class="quiz-tag">${esc(item.tag)}</span>
        <p class="quiz-q-ar" style="margin-bottom:10px;">${esc(item.promptAr)}</p>
        <div class="order-dropzone" data-dropzone="${idx}">
          ${solvedOk
            ? `<strong style="color:var(--success);">${esc(item.answer)}</strong>`
            : `<span style="font-size:12.5px; color:var(--text-muted); direction:rtl;">اضغط على الكلمات بالأسفل لترتيب الجملة هنا...</span>`}
        </div>
        <div class="order-pool" data-pool="${idx}" ${solvedOk ? 'style="display:none;"' : ""}>
          ${shuffled.map((tok, ti) => `<button class="word-tile" data-tok="${esc(tok)}" data-tid="${ti}">${esc(tok)}</button>`).join("")}
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;" ${solvedOk ? 'style="display:none;"' : ""}>
          <button class="btn btn-primary btn-sm" data-check-order="${idx}">✓ تحقق من الترتيب</button>
          <button class="btn btn-secondary btn-sm" data-reset-order="${idx}">↺ إعادة</button>
        </div>
        <div class="quiz-feedback ${saved ? (solvedOk ? "show ok" : "show err") : ""}">${saved ? (solvedOk ? `✓ ممتاز! <strong>${esc(item.answer)}</strong> — ${esc(item.explanationAr)}` : `✕ الترتيب الصحيح: <strong dir="ltr">${esc(item.answer)}</strong><br/>${esc(item.explanationAr)}`) : ""}</div>
      </div>
    `;
  }

  function renderExercises(story, scrollTargetId = null) {
    activeStory = story;
    const shell = document.getElementById("storyExercisesShell");
    if (!shell) return;
    if (!story || !story.exercises) {
      shell.innerHTML = "";
      return;
    }

    const stages = getStagesList(story);
    if (!stages.length) {
      shell.innerHTML = "";
      return;
    }

    const savedMap = getSavedMap();
    const savedCount = Object.keys(savedMap).length;
    const unlockedCount = getUnlockedCount(story, stages, savedMap);
    const allCompleted = stages.every((st) => isStageComplete(st, savedMap));

    const stepperHtml = stages.map((st, sIdx) => {
      const done = isStageComplete(st, savedMap);
      const ans = countStageAnswered(st, savedMap);
      const cls = done ? "done" : (sIdx === unlockedCount - 1 ? "current" : "");
      return `
        <button type="button" class="quiz-step-pill ${cls}" data-jump-stage="${sIdx}">
          <span>${done ? "✓" : "•"}</span>
          <span>${esc(st.title)} (${ans}/${st.items.length})</span>
        </button>
      `;
    }).join("");

    const stagesHtml = stages.slice(0, unlockedCount).map((st, sIdx) => {
      const done = isStageComplete(st, savedMap);
      const ans = countStageAnswered(st, savedMap);
      const cardsHtml = st.items.map((item, idx) => {
        const key = getQuestionKey(st, item, idx);
        const saved = savedMap[key];
        if (st.id === "grammar" && item.type === "order") {
          return renderOrderCard(item, idx, key, saved);
        }
        const tag = st.id === "transfer" ? "Kontext-Transfer" : (item.tag || null);
        return renderMcqCard(item, key, tag, saved);
      }).join("");

      const hasNextLocked = sIdx === unlockedCount - 1 && unlockedCount < stages.length;
      const nextStageTitle = hasNextLocked ? stages[sIdx + 1].title : "";

      return `
        <div class="quiz-stage-block" id="quizStage-${sIdx}" data-stage-idx="${sIdx}">
          <div class="quiz-stage-divider ${done ? "done" : ""}">
            <h4>${done ? "✓ " : ""}${esc(st.title)}</h4>
            <span>${ans} / ${st.items.length}</span>
          </div>
          ${cardsHtml}
          ${hasNextLocked ? `
            <div class="quiz-next-unlock-bar">
              <span>⬇️ يظهر <strong>${esc(nextStageTitle)}</strong> تلقائياً فور إنهاء آخر سؤال هنا</span>
              <button type="button" class="btn btn-secondary btn-sm" data-unlock-next="${sIdx + 1}">فتح القسم التالي الآن ↓</button>
            </div>
          ` : ""}
        </div>
      `;
    }).join("");

    const totalQs = stages.reduce((sum, st) => sum + st.items.length, 0);
    const totalAns = stages.reduce((sum, st) => sum + countStageAnswered(st, savedMap), 0);
    const overallQpct = totalQs ? Math.round((totalAns / totalQs) * 100) : 0;

    let completeHtml = "";
    let nextRec = null;
    if (allCompleted) {
      const { ok, total } = countTotalCorrect(stages, savedMap);
      const pct = total ? Math.round((ok / total) * 100) : 100;
      nextRec = window.LBStorage.getSmartNextLesson(story.id);

      const nextPromptHtml = nextRec && nextRec.story ? `
        <div class="next-lesson-prompt-box ${nextRec.reasonType === "highest_error" ? "review-err" : ""}" id="nextLessonPromptBox">
          <p class="next-lesson-q">🚀 حابب تنتقل لدرس آخر الآن؟</p>
          <div class="next-lesson-preview">
            <div class="de">${esc(nextRec.story.titleDe)}</div>
            <div style="font-size:13px; color:var(--text-secondary);">${esc(nextRec.story.titleAr)} • <span class="ltr-isolate">${esc(nextRec.story.level)}</span></div>
            <div class="reason">${nextRec.reasonType === "highest_error" ? "🎯" : "✨"} ${esc(nextRec.reasonAr)}</div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" id="quizGoNextLessonBtn" style="flex:1;">✓ نعم، انتقل للدرس الآن ←</button>
            <button type="button" class="btn btn-secondary btn-sm" id="quizStayHereBtn">لا، ابقَ هنا</button>
          </div>
        </div>
      ` : "";

      const mast = window.LBStorage.getStoryMastery ? window.LBStorage.getStoryMastery(story.id) : {};
      const deepFlowCardHtml = `
        <div class="deep-flow-hub" id="deepFlowHubBox">
          <div class="deep-flow-head">
            <div>
              <strong>🌊 التدفق العميق للنص — هل تتعمّق الآن أم تنتقل لدرس آخر؟</strong>
              <div style="font-size:11.8px; color:var(--text-secondary);">أكمل مراحل التدفق العميق لتحصد النجوم وتُسجَّل في إنجازاتك:</div>
            </div>
          </div>

          <div class="mastery-tier-grid">
            <div class="mastery-tier-card ${mast.whiteStarAt ? "earned-white" : ""}">
              <div class="mastery-tier-title">
                <span>☆ النجمة البيضاء <span class="check-pair">✓✓</span></span>
                <span class="tier-state">${mast.whiteStarAt ? "مكتملة ✓" : `${(mast.clozeGeneral ? 1 : 0) + (mast.clozeArticles ? 1 : 0)}/2`}</span>
              </div>
              <div class="mastery-tier-actions">
                <button type="button" class="tier-step-btn ${mast.clozeGeneral ? "done" : ""}" data-df-cloze="mixed">${mast.clozeGeneral ? "✓" : "○"} إخفاء Cloze</button>
                <button type="button" class="tier-step-btn ${mast.clozeArticles ? "done" : ""}" data-df-cloze="articles">${mast.clozeArticles ? "✓" : "○"} الأجناس (der/die/das)</button>
              </div>
            </div>

            <div class="mastery-tier-card ${mast.orangeStarAt ? "earned-orange" : ""}">
              <div class="mastery-tier-title">
                <span>🟠★ النجمة البرتقالية</span>
                <span class="tier-state">${mast.orangeStarAt ? "مكتملة ✓" : `${(mast.clozePreps ? 1 : 0) + (mast.clozePrimary ? 1 : 0)}/2`}</span>
              </div>
              <div class="mastery-tier-actions">
                <button type="button" class="tier-step-btn ${mast.clozePreps ? "done" : ""}" data-df-cloze="prepositions">${mast.clozePreps ? "✓" : "○"} حروف الجر</button>
                <button type="button" class="tier-step-btn ${mast.clozePrimary ? "done" : ""}" data-df-cloze="primary">${mast.clozePrimary ? "✓" : "○"} الكلمات الأساسية</button>
              </div>
            </div>

            <div class="mastery-tier-card ${mast.diamondStarAt ? "earned-diamond" : ""}">
              <div class="mastery-tier-title">
                <span>💎 النجمة الماسية <span class="check-pair">✓✓✓</span></span>
                <span class="tier-state">${mast.diamondStarAt ? "مكتملة ✓" : `${(mast.dictationPassed ? 1 : 0) + (mast.backTransPassed ? 1 : 0)}/2`}</span>
              </div>
              <div class="mastery-tier-actions">
                <button type="button" class="tier-step-btn ${mast.dictationPassed ? "done" : ""}" id="dfStartDictationBtn">${mast.dictationPassed ? "✓" : "○"} إملاء (2–3 جمل عشوائية)</button>
                <button type="button" class="tier-step-btn ${mast.backTransPassed ? "done" : ""}" id="dfStartBackTransBtn">${mast.backTransPassed ? "✓" : "○"} استرجاع عكسي (3–5 جمل)</button>
              </div>
            </div>
          </div>
        </div>
      `;

      const wasBlindQuiz = !!(window.LBAudioReader && window.LBAudioReader.isBlindfoldQuizMode && window.LBAudioReader.isBlindfoldQuizMode());
      const blindVictoryBanner = wasBlindQuiz
        ? `<div style="margin:8px 0 11px; padding:10px 12px; border-radius:12px; background:var(--success-soft); border:1.5px solid var(--success-border); color:var(--success); font-size:12.8px; font-weight:800;">
            🎧 إنجاز سماعي رائع! أنهيت التدريبات بالاعتماد على الاستماع فقط بدون قراءة النص!
            <div style="margin-top:8px;"><button type="button" class="btn btn-primary btn-sm" id="quizRevealFullTextBtn">📖 إظهار النص الكامل الآن للمراجعة</button></div>
          </div>`
        : "";

      completeHtml = `
        <div class="quiz-complete-card" id="quizAllDoneCard">
          <h4>🎉 أحسنت! أنهيت جميع اختبارات هذا الدرس</h4>
          <p>نتيجتك: <strong class="ltr-isolate num-tab">${ok}/${total} (${pct}%)</strong> — تم تعليم الدرس كمقروء ومكتمل تلقائياً ✓</p>
          ${(() => {
            const fl = window.LBStorage.getStoryFluencyScore ? window.LBStorage.getStoryFluencyScore(story) : null;
            if (!fl) return "";
            return `<div style="margin:8px 0 12px;"><span class="fluency-pill ${fl.tier}">🎯 مقياس الفهم الحقيقي: <b class="ltr-isolate num-tab">${fl.pct}%</b> — ${esc(fl.verdictAr)}</span></div>`;
          })()}
          ${blindVictoryBanner}
          ${deepFlowCardHtml}
          ${nextPromptHtml}
          <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap; margin-top:8px;">
            <button type="button" class="btn btn-primary btn-sm" id="quizDoneBuiltInAnkiBtn">🧠 راجع كلمات الدرس في Anki المدمج</button>
            <button type="button" class="btn btn-secondary btn-sm" id="quizDoneExportAnkiBtn">📤 تصدير خارجي لـ Anki</button>
            <button type="button" class="btn btn-secondary btn-sm" id="quizDoneBackLibBtn">📚 العودة للمكتبة</button>
          </div>
        </div>
      `;
    }

    shell.innerHTML = `
      <div class="exercises-head">
        <div>
          <h3>⚡ تمارين تثبيت متسلسلة</h3>
          <span style="font-size:13px; color:var(--text-secondary);">أنهِ كل قسم ليفتح القسم التالي تحته تلقائياً حتى إتمام الدرس</span>
        </div>
        ${savedCount > 0 ? `<button class="btn btn-secondary btn-sm" id="resetStoryQuizBtn" title="إعادة فتح التمارين للتدريب الحر دون التأثير على إحصاءات القواعد">↺ إعادة التدريب</button>` : ""}
      </div>

      <div class="quiz-overall-progress">
        <div class="quiz-overall-meta">
          <span>${allCompleted ? "✓ اكتملت جميع التمارين" : "تقدمك في التمارين"}</span>
          <span class="ltr-isolate num-tab" id="quizOverallCounter">${totalAns}/${totalQs} (${overallQpct}%)</span>
        </div>
        <div class="quiz-overall-track">
          <div class="quiz-overall-fill ${allCompleted ? "all-done" : ""}" id="quizOverallFill" style="width:${overallQpct}%"></div>
        </div>
      </div>

      <div class="quiz-stepper">${stepperHtml}</div>
      <div id="quizFlowContainer">${stagesHtml}${completeHtml}</div>
    `;

    // Wire reset button
    const resetBtn = shell.querySelector("#resetStoryQuizBtn");
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        delete manualUnlockedStages[story.id];
        window.LBStorage.clearStoryQuizAnswersForPractice(story.id);
        renderExercises(story);
        window.LBApp.showToast("تمت إعادة فتح التمارين للتدريب الحر ↺");
      });
    }

    // Wire top stepper jumps
    shell.querySelectorAll("[data-jump-stage]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.jumpStage);
        if (!manualUnlockedStages[story.id]) manualUnlockedStages[story.id] = new Set();
        for (let i = 1; i <= idx; i++) manualUnlockedStages[story.id].add(i);
        renderExercises(story, `quizStage-${idx}`);
      });
    });

    // Wire manual early unlock button
    shell.querySelectorAll("[data-unlock-next]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextIdx = Number(btn.dataset.unlockNext);
        if (!manualUnlockedStages[story.id]) manualUnlockedStages[story.id] = new Set();
        manualUnlockedStages[story.id].add(nextIdx);
        renderExercises(story, `quizStage-${nextIdx}`);
      });
    });

    // Wire Deep Flow Hub & completion card buttons
    shell.querySelectorAll("[data-df-cloze]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.dfCloze;
        if (window.LBLabs && window.LBLabs.applyClozeMode) {
          window.LBLabs.applyClozeMode(mode);
          const paper = document.getElementById("readerPaper");
          if (paper) paper.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });
    const dfDictBtn = shell.querySelector("#dfStartDictationBtn");
    if (dfDictBtn) {
      dfDictBtn.addEventListener("click", () => {
        if (window.LBLabs && window.LBLabs.openDictationLab) window.LBLabs.openDictationLab({ deepFlow: true });
      });
    }
    const dfBtBtn = shell.querySelector("#dfStartBackTransBtn");
    if (dfBtBtn) {
      dfBtBtn.addEventListener("click", () => {
        if (window.LBScience && window.LBScience.openBackTransModal) window.LBScience.openBackTransModal();
      });
    }

    const revealFullTextBtn = shell.querySelector("#quizRevealFullTextBtn");
    if (revealFullTextBtn) {
      revealFullTextBtn.addEventListener("click", () => {
        if (window.LBAudioReader && window.LBAudioReader.exitBlindfoldQuizMode) {
          window.LBAudioReader.exitBlindfoldQuizMode(true);
        }
      });
    }
    const doneBuiltInBtn = shell.querySelector("#quizDoneBuiltInAnkiBtn");
    if (doneBuiltInBtn) {
      doneBuiltInBtn.addEventListener("click", () => {
        if (window.LBVault && window.LBVault.openBuiltInAnkiDeck) {
          window.LBVault.openBuiltInAnkiDeck(`story::${story.id}`);
        }
      });
    }
    const doneAnkiBtn = shell.querySelector("#quizDoneExportAnkiBtn");
    if (doneAnkiBtn) {
      doneAnkiBtn.addEventListener("click", () => {
        if (window.LBAnki && window.LBAnki.openForSingleStory) {
          window.LBAnki.openForSingleStory(story.id);
        } else {
          window.LBApp.switchView("anki");
        }
      });
    }
    const doneLibBtn = shell.querySelector("#quizDoneBackLibBtn");
    if (doneLibBtn) {
      doneLibBtn.addEventListener("click", () => window.LBApp.switchView("library"));
    }
    const goNextBtn = shell.querySelector("#quizGoNextLessonBtn");
    if (goNextBtn && nextRec && nextRec.story) {
      goNextBtn.addEventListener("click", () => {
        window.LBApp.openStoryById(nextRec.story.id);
      });
    }
    const stayBtn = shell.querySelector("#quizStayHereBtn");
    if (stayBtn) {
      stayBtn.addEventListener("click", () => {
        const box = shell.querySelector("#nextLessonPromptBox");
        if (box) box.style.display = "none";
      });
    }

    // Wire interactive cards inside all currently visible stages
    stages.slice(0, unlockedCount).forEach((stage, sIdx) => {
      const stageEl = shell.querySelector(`#quizStage-${sIdx}`);
      if (!stageEl) return;
      wireStageCards(stageEl, stage, sIdx, stages);
    });

    if (scrollTargetId) {
      const targetEl = document.getElementById(scrollTargetId);
      if (targetEl) {
        requestAnimationFrame(() => {
          try { targetEl.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
        });
      }
    }
  }

  function handleAfterQuestionAnswered(sIdx, stages) {
    if (!activeStory) return;
    if (window.LBInsights && window.LBInsights.recordSessionQuiz) window.LBInsights.recordSessionQuiz();
    const savedMap = getSavedMap();
    const curStage = stages[sIdx];
    const stageJustDone = isStageComplete(curStage, savedMap);
    const allDone = stages.every((st) => isStageComplete(st, savedMap));

    // Update top stepper counts cleanly without interrupting feedback reading
    if (allDone) {
      const wasDoneBefore = window.LBStorage.isStoryCompleted(activeStory.id);
      window.LBStorage.setStoryCompleted(activeStory.id, true);
      if (window.LBAudioReader && window.LBAudioReader.isBlindfoldQuizMode && window.LBAudioReader.isBlindfoldQuizMode() && window.LBStorage.recordBlindfoldResult) {
        window.LBStorage.recordBlindfoldResult(activeStory.id, null, null, { quizPassed: true });
      }
      if (window.LBReader && window.LBReader.updateDoneButton) window.LBReader.updateDoneButton();
      window.LBApp.refreshCounters();
      if (!wasDoneBefore && window.LBSfx) {
        setTimeout(() => window.LBSfx.playCelebrate(), 260);
      }
      setTimeout(() => {
        renderExercises(activeStory, "quizAllDoneCard");
        window.LBApp.showToast("🎉 أنهيت جميع الاختبارات — تم تعليم الدرس كمقروء ومكتمل ✓");
      }, 520);
      return;
    }

    if (stageJustDone && sIdx + 1 < stages.length) {
      const nextIdx = sIdx + 1;
      const alreadyVisible = !!document.getElementById(`quizStage-${nextIdx}`);
      if (!alreadyVisible) {
        setTimeout(() => {
          renderExercises(activeStory, `quizStage-${nextIdx}`);
          window.LBApp.showToast(`✓ ممتاز! انتقلت إلى ${stages[nextIdx].title}`);
        }, 560);
        return;
      }
    }

    // Lightweight counter update on the visible stage divider & stepper pill
    const ans = countStageAnswered(curStage, savedMap);
    const pill = document.querySelector(`.quiz-step-pill[data-jump-stage="${sIdx}"]`);
    if (pill) {
      pill.innerHTML = `<span>${stageJustDone ? "✓" : "•"}</span><span>${esc(curStage.title)} (${ans}/${curStage.items.length})</span>`;
      if (stageJustDone) pill.classList.add("done");
    }
    const divSpan = document.querySelector(`#quizStage-${sIdx} .quiz-stage-divider span`);
    if (divSpan) divSpan.textContent = `${ans} / ${curStage.items.length}`;
    const totQs = stages.reduce((sum, st) => sum + st.items.length, 0);
    const totAns = stages.reduce((sum, st) => sum + countStageAnswered(st, savedMap), 0);
    const pctNow = totQs ? Math.round((totAns / totQs) * 100) : 0;
    const cEl = document.getElementById("quizOverallCounter");
    if (cEl) cEl.textContent = `${totAns}/${totQs} (${pctNow}%)`;
    const fEl = document.getElementById("quizOverallFill");
    if (fEl) fEl.style.width = `${pctNow}%`;
  }

  function wireStageCards(stageEl, stage, sIdx, stages) {
    const savedMap = getSavedMap();
    const cards = stageEl.querySelectorAll(".quiz-card");

    stage.items.forEach((item, idx) => {
      const card = cards[idx];
      if (!card) return;
      const key = getQuestionKey(stage, item, idx);

      if (stage.id === "grammar" && item.type === "order") {
        if (savedMap[key] && savedMap[key].isOk) return;
        const dropzone = card.querySelector(`[data-dropzone="${idx}"]`);
        const pool = card.querySelector(`[data-pool="${idx}"]`);
        const fb = card.querySelector(".quiz-feedback");
        const placed = [];

        function redrawOrder() {
          if (placed.length === 0) {
            dropzone.innerHTML = `<span style="font-size:12.5px; color:var(--text-muted); direction:rtl;">اضغط على الكلمات بالأسفل لترتيب الجملة هنا...</span>`;
          } else {
            dropzone.innerHTML = placed.map((p, pi) =>
              `<button class="word-tile placed" data-placed-i="${pi}">${esc(p.tok)}</button>`
            ).join("");
            dropzone.querySelectorAll("[data-placed-i]").forEach((btn) => {
              btn.addEventListener("click", () => {
                const pi = Number(btn.dataset.placedI);
                const removed = placed.splice(pi, 1)[0];
                const poolBtn = pool.querySelector(`[data-tid="${removed.tid}"]`);
                if (poolBtn) poolBtn.style.display = "";
                redrawOrder();
              });
            });
          }
        }

        pool.querySelectorAll(".word-tile").forEach((btn) => {
          btn.addEventListener("click", () => {
            placed.push({ tok: btn.dataset.tok, tid: btn.dataset.tid });
            btn.style.display = "none";
            redrawOrder();
          });
        });

        card.querySelector(`[data-reset-order="${idx}"]`).addEventListener("click", () => {
          placed.length = 0;
          pool.querySelectorAll(".word-tile").forEach((b) => (b.style.display = ""));
          fb.className = "quiz-feedback";
          redrawOrder();
        });

        card.querySelector(`[data-check-order="${idx}"]`).addEventListener("click", () => {
          if (placed.length === 0) {
            window.LBApp.showToast("اختر الكلمات لترتيب الجملة أولاً.");
            return;
          }
          const userSeq = placed.map((p) => p.tok.toLowerCase()).join(" ");
          const targetSeq = item.correctTokens.map((t) => t.toLowerCase()).join(" ");
          const isOk = userSeq === targetSeq;

          if (window.LBInsights && window.LBInsights.markPracticeActivity) window.LBInsights.markPracticeActivity();
          window.LBStorage.saveQuizAnswer(activeStory.id, key, { isOk }, item.tag || null);
          if (window.LBSfx) { if (isOk) window.LBSfx.playCorrect(); else window.LBSfx.playWrong(); }

          fb.className = `quiz-feedback show ${isOk ? "ok" : "err"}`;
          fb.innerHTML = isOk
            ? `✓ ممتاز! <strong>${esc(item.answer)}</strong> — ${esc(item.explanationAr)}`
            : `✕ الترتيب الصحيح: <strong dir="ltr">${esc(item.answer)}</strong><br/>${esc(item.explanationAr)}`;

          handleAfterQuestionAnswered(sIdx, stages);
        });
      } else {
        if (savedMap[key]) return;
        const fb = card.querySelector(".quiz-feedback");
        const grammarTag = stage.id === "transfer" ? "Kontext-Transfer" : (item.tag || null);

        card.querySelectorAll(".quiz-choice-btn").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (getSavedMap()[key]) return;
            const chosen = Number(btn.dataset.optIdx);
            const isOk = chosen === item.correctIndex;
            if (window.LBInsights && window.LBInsights.markPracticeActivity) window.LBInsights.markPracticeActivity();
          window.LBStorage.saveQuizAnswer(activeStory.id, key, { chosen, isOk }, grammarTag);

            card.querySelectorAll(".quiz-choice-btn").forEach((b) => {
              b.disabled = true;
              if (Number(b.dataset.optIdx) === item.correctIndex) b.classList.add("correct");
            });
            if (!isOk) btn.classList.add("wrong");
            if (window.LBSfx) { if (isOk) window.LBSfx.playCorrect(); else window.LBSfx.playWrong(); }

            fb.className = `quiz-feedback show ${isOk ? "ok" : "err"}`;
            fb.textContent = (isOk ? "✓ " : "✕ ") + (item.explanationAr || "");

            handleAfterQuestionAnswered(sIdx, stages);
          });
        });
      }
    });
  }

  return { renderExercises };
})();
