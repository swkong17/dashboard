(() => {
    const closeEmojiPickers = except => {
        document.querySelectorAll('[data-emoji-picker]').forEach(picker => {
            if (picker === except) return;
            picker.querySelector('.emoji-popover').hidden = true;
            picker.querySelector('.emoji-trigger').setAttribute('aria-expanded', 'false');
        });
    };

    document.addEventListener('click', async event => {
        const emojiTrigger = event.target.closest('.emoji-trigger');
        if (emojiTrigger) {
            const picker = emojiTrigger.closest('[data-emoji-picker]');
            const popover = picker.querySelector('.emoji-popover');
            const willOpen = popover.hidden;
            closeEmojiPickers(picker);
            popover.hidden = !willOpen;
            emojiTrigger.setAttribute('aria-expanded', String(willOpen));
            return;
        }

        const emojiChoice = event.target.closest('[data-emoji]');
        if (emojiChoice) {
            const picker = emojiChoice.closest('[data-emoji-picker]');
            const compose = picker.closest('.comment-compose');
            const input = compose.querySelector('[data-emoji-input]');
            const start = input.selectionStart ?? input.value.length;
            const end = input.selectionEnd ?? start;
            input.setRangeText(emojiChoice.dataset.emoji, start, end, 'end');
            input.focus();
            picker.querySelector('.emoji-popover').hidden = true;
            picker.querySelector('.emoji-trigger').setAttribute('aria-expanded', 'false');
            return;
        }

        if (!event.target.closest('[data-emoji-picker]')) closeEmojiPickers();

        const fontButton = event.target.closest('[data-font-size]');
        if (fontButton) {
            const articleContent = document.querySelector('[data-article-content]');
            if (!articleContent) return;
            const currentSize = Number.parseFloat(getComputedStyle(articleContent).fontSize);
            const nextSize = {
                decrease: Math.max(14, currentSize - 1),
                reset: 16,
                increase: Math.min(24, currentSize + 1)
            }[fontButton.dataset.fontSize];
            articleContent.style.fontSize = `${nextSize}px`;
            return;
        }

        const copyButton = event.target.closest('[data-copy-url]');
        if (copyButton) {
            const feedback = document.querySelector('[data-copy-feedback]');
            try {
                if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(window.location.href);
                } else {
                    const fallback = document.createElement('textarea');
                    fallback.value = window.location.href;
                    fallback.setAttribute('readonly', '');
                    fallback.style.position = 'fixed';
                    fallback.style.opacity = '0';
                    document.body.appendChild(fallback);
                    fallback.select();
                    const copied = document.execCommand('copy');
                    fallback.remove();
                    if (!copied) throw new Error('Clipboard copy was rejected');
                }
                feedback.textContent = '링크가 복사되었습니다.';
            } catch (error) {
                console.error('게시글 링크 복사 실패:', error);
                feedback.textContent = '링크 복사에 실패했습니다. 주소창에서 복사해 주세요.';
            }
            return;
        }

        const likeButton = event.target.closest('[data-like-url]');
        if (!likeButton || likeButton.disabled) return;
        const feedback = likeButton.parentElement.querySelector('[data-like-feedback]');
        likeButton.disabled = true;
        try {
            const response = await fetch(likeButton.dataset.likeUrl, {
                method: 'POST',
                headers: {'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest'},
                credentials: 'same-origin'
            });
            const result = await response.json();
            if (response.status === 401 && result.redirect) {
                window.location.assign(result.redirect);
                return;
            }
            if (!response.ok) throw new Error(result.error || 'Like update failed');

            likeButton.classList.toggle('is-liked', result.liked);
            likeButton.setAttribute('aria-pressed', String(result.liked));
            likeButton.querySelector('.like-heart').textContent = result.liked ? '♥' : '♡';
            likeButton.querySelector('[data-like-count]').textContent = String(result.likeCount);
            if (feedback) feedback.textContent = '';
        } catch (error) {
            console.error('좋아요 처리 실패:', error);
            if (feedback) feedback.textContent = '좋아요 처리에 실패했습니다. 다시 시도해 주세요.';
        } finally {
            likeButton.disabled = false;
        }
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') closeEmojiPickers();
    });

    document.addEventListener('change', event => {
        const sortSelect = event.target.closest('.sort-form select[name="sort"]');
        if (sortSelect) sortSelect.form.requestSubmit();
    });
})();
