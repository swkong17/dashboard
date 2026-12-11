// express 모듈 불러오기
const express = require('express');
// 라우터 생성
const router = express.Router();
const dbConn = require('../db/dbconnect');
const requireLogin = require('../middleware/requireLogin');

router.use(requireLogin);

const SORT_ORDERS = {
    latest: 'b.id DESC',
    views: 'b.viewcount DESC, b.id DESC',
    comments: 'comment_count DESC, b.id DESC',
    likes: 'like_count DESC, b.id DESC'
};

function getListContext(req) {
    const rawPage = Number(req.params.page ?? req.query.page ?? 0);
    const page = Number.isSafeInteger(rawPage) && rawPage >= 0 ? rawPage : 0;
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const sort = Object.hasOwn(SORT_ORDERS, req.query.sort) ? req.query.sort : 'latest';
    const fromLiked = req.query.from === 'liked';
    return {page, q, sort, fromLiked};
}

function getListUrl(page, q, sort, likedOnly = false) {
    const params = new URLSearchParams();
    if (page > 0) params.set('page', String(page));
    if (q) params.set('q', q);
    if (sort !== 'latest') params.set('sort', sort);
    const query = params.toString();
    const path = likedOnly ? '/board/liked' : '/board/list';
    return `${path}${query ? `?${query}` : ''}`;
}

function getDetailUrl(postId, context) {
    const params = new URLSearchParams();
    if (context.page > 0) params.set('page', String(context.page));
    if (context.q) params.set('q', context.q);
    if (context.sort !== 'latest') params.set('sort', context.sort);
    if (context.fromLiked) params.set('from', 'liked');
    const query = params.toString();
    return `/board/view/${postId}${query ? `?${query}` : ''}#comments`;
}

async function findPost(id) {
    const sql = `SELECT id, userid, title, content,
                        DATE_FORMAT(regdate, '%Y-%m-%d %H:%i:%s') AS regdate,
                        viewcount
                 FROM board WHERE id = ?`;
    const [rows] = await dbConn.execute(sql, [id]);
    return rows[0];
}

async function renderPostList(req, res, likedOnly = false) {
    const {page: requestedPage, q, sort} = getListContext(req);
    const pageSize = 10;
    const search = `%${q}%`;
    const whereParts = [];
    const filterParams = [];

    if (q) {
        whereParts.push('(b.title LIKE ? OR b.content LIKE ? OR b.userid LIKE ?)');
        filterParams.push(search, search, search);
    }

    const likedJoin = likedOnly
        ? 'INNER JOIN board_like AS own_like ON own_like.board_id = b.id AND own_like.userid = ?'
        : '';
    const fromSql = `
        FROM board AS b
        ${likedJoin}
        LEFT JOIN (
            SELECT board_id, COUNT(*) AS comment_count
            FROM board_comment
            GROUP BY board_id
        ) AS comment_stats ON comment_stats.board_id = b.id
        LEFT JOIN (
            SELECT board_id, COUNT(*) AS like_count
            FROM board_like
            GROUP BY board_id
        ) AS like_stats ON like_stats.board_id = b.id
    `;
    const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';
    const queryParams = likedOnly
        ? [req.session.user.userid, ...filterParams]
        : filterParams;

    try {
        const [countRows] = await dbConn.execute(
            `SELECT COUNT(*) AS cnt ${fromSql} ${whereSql}`,
            queryParams
        );
        const totalCount = Number(countRows[0].cnt);
        const totalPage = Math.ceil(totalCount / pageSize);
        const page = totalPage > 0 ? Math.min(requestedPage, totalPage - 1) : 0;
        const offset = page * pageSize;
        const [rows] = await dbConn.execute(
            `SELECT b.id, b.userid, b.title,
                    DATE_FORMAT(b.regdate, '%Y-%m-%d %H:%i:%s') AS regdate,
                    b.viewcount,
                    COALESCE(comment_stats.comment_count, 0) AS comment_count,
                    COALESCE(like_stats.like_count, 0) AS like_count
             ${fromSql}
             ${whereSql}
             ORDER BY ${SORT_ORDERS[sort]}
             LIMIT ? OFFSET ?`,
            [...queryParams, pageSize, offset]
        );
        const listPath = likedOnly ? '/board/liked' : '/board/list';

        return res.render('list', {
            rows,
            page,
            totalPage,
            q,
            sort,
            listPath,
            likedOnly,
            user: req.session.user
        });
    } catch(err) {
        console.error('게시판 목록 조회 오류:', err);
        return res.status(500).send('게시판 목록 조회 중 오류가 발생했습니다.');
    }
}

async function findComment(postId, commentId) {
    const [rows] = await dbConn.execute(
        `SELECT id, board_id, userid, username, content,
                DATE_FORMAT(regdate, '%Y-%m-%d %H:%i:%s') AS regdate,
                DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
         FROM board_comment
         WHERE board_id = ? AND id = ?`,
        [postId, commentId]
    );
    return rows[0];
}

async function toggleLike(table, foreignKey, entityId, userid) {
    const [existing] = await dbConn.execute(
        `SELECT id FROM ${table} WHERE ${foreignKey} = ? AND userid = ?`,
        [entityId, userid]
    );
    let liked;

    if (existing.length > 0) {
        await dbConn.execute(
            `DELETE FROM ${table} WHERE ${foreignKey} = ? AND userid = ?`,
            [entityId, userid]
        );
        liked = false;
    } else {
        const [result] = await dbConn.execute(
            `INSERT IGNORE INTO ${table} (${foreignKey}, userid) VALUES (?, ?)`,
            [entityId, userid]
        );
        liked = result.affectedRows > 0;
        if (!liked) {
            const [current] = await dbConn.execute(
                `SELECT id FROM ${table} WHERE ${foreignKey} = ? AND userid = ?`,
                [entityId, userid]
            );
            liked = current.length > 0;
        }
    }

    const [countRows] = await dbConn.execute(
        `SELECT COUNT(*) AS cnt FROM ${table} WHERE ${foreignKey} = ?`,
        [entityId]
    );
    return {liked, likeCount: Number(countRows[0].cnt)};
}

function validId(value) {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// 게시글 작성
router.route('/write')
.get((req, res) => {
    return res.render('write', {user: req.session.user});
})
.post(async(req, res) => {
    const {title, content} = req.body;
    if (![title, content].every(value => typeof value === 'string' && value.trim())) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    }

    try {
        await dbConn.execute(
            'INSERT INTO board (userid, title, content) VALUES (?, ?, ?)',
            [req.session.user.userid, title.trim(), content.trim()]
        );
        return res.redirect('/board/list');
    } catch(err) {
        console.error('게시글 등록 오류:', err);
        return res.status(500).send('게시글 등록 중 오류가 발생했습니다.');
    }
});

// 내가 좋아요한 글 목록
router.get('/liked', async(req, res) => renderPostList(req, res, true));

// 게시글 목록
router.get(['/list', '/list/:page'], async(req, res) => renderPostList(req, res));

// 게시글 상세보기
router.get('/view/:id', async(req, res) => {
    const id = validId(req.params.id);
    if (!id) return res.status(400).send('올바르지 않은 게시글 번호입니다.');

    const context = getListContext(req);
    try {
        let row = await findPost(id);
        if (!row) return res.status(404).send('게시글을 찾을 수 없습니다.');

        if (row.userid !== req.session.user.userid) {
            await dbConn.execute(
                'UPDATE board SET viewcount = COALESCE(viewcount, 0) + 1 WHERE id = ? AND userid <> ?',
                [id, req.session.user.userid]
            );
            row = await findPost(id);
            if (!row) return res.status(404).send('게시글을 찾을 수 없습니다.');
        }

        const [commentRows, commentCountRows, postLikeRows] = await Promise.all([
            dbConn.execute(
                `SELECT c.id, c.userid, c.username, c.content,
                        DATE_FORMAT(c.regdate, '%Y-%m-%d %H:%i:%s') AS regdate,
                        DATE_FORMAT(c.updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at,
                        COALESCE(comment_likes.like_count, 0) AS like_count,
                        IF(my_like.id IS NULL, 0, 1) AS liked_by_me
                 FROM board_comment AS c
                 LEFT JOIN (
                     SELECT comment_id, COUNT(*) AS like_count
                     FROM comment_like
                     GROUP BY comment_id
                 ) AS comment_likes ON comment_likes.comment_id = c.id
                 LEFT JOIN comment_like AS my_like
                    ON my_like.comment_id = c.id AND my_like.userid = ?
                 WHERE c.board_id = ?
                 ORDER BY c.regdate ASC, c.id ASC`,
                [req.session.user.userid, id]
            ),
            dbConn.execute('SELECT COUNT(*) AS cnt FROM board_comment WHERE board_id = ?', [id]),
            dbConn.execute(
                `SELECT COUNT(*) AS like_count,
                        COALESCE(MAX(userid = ?), 0) AS liked_by_me
                 FROM board_like WHERE board_id = ?`,
                [req.session.user.userid, id]
            )
        ]);

        return res.render('view', {
            row,
            comments: commentRows[0],
            commentCount: Number(commentCountRows[0][0].cnt),
            postLikeCount: Number(postLikeRows[0][0].like_count),
            postLiked: Boolean(postLikeRows[0][0].liked_by_me),
            isOwner: row.userid === req.session.user.userid,
            user: req.session.user,
            page: context.page,
            q: context.q,
            sort: context.sort,
            fromLiked: context.fromLiked,
            listUrl: getListUrl(context.page, context.q, context.sort, context.fromLiked),
            detailUrl: getDetailUrl(id, context)
        });
    } catch(err) {
        console.error(`${id}번 게시글 조회 오류:`, err);
        return res.status(500).send('게시글 조회 중 오류가 발생했습니다.');
    }
});

// 게시글 좋아요 토글
router.post('/view/:id/like', async(req, res) => {
    const id = validId(req.params.id);
    if (!id) return res.status(400).json({error: 'invalid_post_id'});

    try {
        const [posts] = await dbConn.execute('SELECT id FROM board WHERE id = ?', [id]);
        if (posts.length === 0) return res.status(404).json({error: 'post_not_found'});
        const result = await toggleLike('board_like', 'board_id', id, req.session.user.userid);
        return res.json(result);
    } catch(err) {
        console.error(`${id}번 게시글 좋아요 오류:`, err);
        return res.status(500).json({error: 'like_update_failed'});
    }
});

// 댓글 작성
router.post('/view/:id/comments', async(req, res) => {
    const id = validId(req.params.id);
    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
    if (!id) return res.status(400).send('올바르지 않은 게시글 번호입니다.');
    if (!content || content.length > 5000) {
        return res.status(400).send('댓글은 1자 이상 5000자 이하로 입력해 주세요.');
    }

    try {
        const [posts] = await dbConn.execute('SELECT id FROM board WHERE id = ?', [id]);
        if (posts.length === 0) return res.status(404).send('게시글을 찾을 수 없습니다.');
        await dbConn.execute(
            'INSERT INTO board_comment (board_id, userid, username, content) VALUES (?, ?, ?, ?)',
            [id, req.session.user.userid, req.session.user.name, content]
        );
        return res.redirect(getDetailUrl(id, getListContext(req)));
    } catch(err) {
        console.error(`${id}번 게시글 댓글 등록 오류:`, err);
        return res.status(500).send('댓글 등록 중 오류가 발생했습니다.');
    }
});

// 댓글 수정
router.route('/view/:postId/comments/:commentId/edit')
.get(async(req, res) => {
    const postId = validId(req.params.postId);
    const commentId = validId(req.params.commentId);
    if (!postId || !commentId) return res.status(400).send('올바르지 않은 댓글 번호입니다.');

    try {
        const comment = await findComment(postId, commentId);
        if (!comment) return res.status(404).send('댓글을 찾을 수 없습니다.');
        if (comment.userid !== req.session.user.userid) {
            return res.status(403).send('작성자만 댓글을 수정할 수 있습니다.');
        }
        const context = getListContext(req);
        return res.render('comment_edit', {
            comment,
            postId,
            detailUrl: getDetailUrl(postId, context),
            page: context.page,
            q: context.q,
            sort: context.sort,
            fromLiked: context.fromLiked
        });
    } catch(err) {
        console.error(`${commentId}번 댓글 조회 오류:`, err);
        return res.status(500).send('댓글 조회 중 오류가 발생했습니다.');
    }
})
.post(async(req, res) => {
    const postId = validId(req.params.postId);
    const commentId = validId(req.params.commentId);
    const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';
    if (!postId || !commentId) return res.status(400).send('올바르지 않은 댓글 번호입니다.');
    if (!content || content.length > 5000) {
        return res.status(400).send('댓글은 1자 이상 5000자 이하로 입력해 주세요.');
    }

    try {
        const comment = await findComment(postId, commentId);
        if (!comment) return res.status(404).send('댓글을 찾을 수 없습니다.');
        if (comment.userid !== req.session.user.userid) {
            return res.status(403).send('작성자만 댓글을 수정할 수 있습니다.');
        }
        await dbConn.execute(
            `UPDATE board_comment
             SET content = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ? AND board_id = ? AND userid = ?`,
            [content, commentId, postId, req.session.user.userid]
        );
        return res.redirect(getDetailUrl(postId, getListContext(req)));
    } catch(err) {
        console.error(`${commentId}번 댓글 수정 오류:`, err);
        return res.status(500).send('댓글 수정 중 오류가 발생했습니다.');
    }
});

// 댓글 좋아요 토글
router.post('/comments/:commentId/like', async(req, res) => {
    const commentId = validId(req.params.commentId);
    if (!commentId) return res.status(400).json({error: 'invalid_comment_id'});

    try {
        const [comments] = await dbConn.execute(
            'SELECT id FROM board_comment WHERE id = ?',
            [commentId]
        );
        if (comments.length === 0) return res.status(404).json({error: 'comment_not_found'});
        const result = await toggleLike('comment_like', 'comment_id', commentId, req.session.user.userid);
        return res.json(result);
    } catch(err) {
        console.error(`${commentId}번 댓글 좋아요 오류:`, err);
        return res.status(500).json({error: 'like_update_failed'});
    }
});

// 게시글 수정
router.route('/edit/:id')
.get(async(req, res) => {
    const id = validId(req.params.id);
    if (!id) return res.status(400).send('올바르지 않은 게시글 번호입니다.');

    try {
        const row = await findPost(id);
        if (!row) return res.status(404).send('게시글을 찾을 수 없습니다.');
        if (row.userid !== req.session.user.userid) {
            return res.status(403).send('작성자만 게시글을 수정할 수 있습니다.');
        }

        const context = getListContext(req);
        return res.render('edit', {
            row,
            page: context.page,
            q: context.q,
            sort: context.sort,
            fromLiked: context.fromLiked
        });
    } catch(err) {
        console.error(`${id}번 게시글 수정 화면 조회 오류:`, err);
        return res.status(500).send('게시글 조회 중 오류가 발생했습니다.');
    }
})
.post(async(req, res) => {
    const id = validId(req.params.id);
    if (!id) return res.status(400).send('올바르지 않은 게시글 번호입니다.');
    const {title, content} = req.body;
    if (![title, content].every(value => typeof value === 'string' && value.trim())) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
    }

    try {
        const row = await findPost(id);
        if (!row) return res.status(404).send('게시글을 찾을 수 없습니다.');
        if (row.userid !== req.session.user.userid) {
            return res.status(403).send('작성자만 게시글을 수정할 수 있습니다.');
        }

        await dbConn.execute(
            'UPDATE board SET title = ?, content = ? WHERE id = ? AND userid = ?',
            [title.trim(), content.trim(), id, req.session.user.userid]
        );
        const context = getListContext(req);
        return res.redirect(getListUrl(context.page, context.q, context.sort, context.fromLiked));
    } catch(err) {
        console.error(`${id}번 게시글 수정 오류:`, err);
        return res.status(500).send('게시글 수정 중 오류가 발생했습니다.');
    }
});

// 게시글 삭제
router.route('/delete/:id')
.get(async(req, res) => {
    const id = validId(req.params.id);
    if (!id) return res.status(400).send('올바르지 않은 게시글 번호입니다.');

    try {
        const row = await findPost(id);
        if (!row) return res.status(404).send('게시글을 찾을 수 없습니다.');
        if (row.userid !== req.session.user.userid) {
            return res.status(403).send('작성자만 게시글을 삭제할 수 있습니다.');
        }
        const context = getListContext(req);
        return res.render('delete', {
            id,
            page: context.page,
            q: context.q,
            sort: context.sort,
            fromLiked: context.fromLiked
        });
    } catch(err) {
        console.error(`${id}번 게시글 삭제 확인 오류:`, err);
        return res.status(500).send('게시글 조회 중 오류가 발생했습니다.');
    }
})
.post(async(req, res) => {
    const id = validId(req.params.id);
    if (!id) return res.status(400).send('올바르지 않은 게시글 번호입니다.');

    try {
        const row = await findPost(id);
        if (!row) return res.status(404).send('게시글을 찾을 수 없습니다.');
        if (row.userid !== req.session.user.userid) {
            return res.status(403).send('작성자만 게시글을 삭제할 수 있습니다.');
        }

        const [result] = await dbConn.execute(
            'DELETE FROM board WHERE id = ? AND userid = ?',
            [id, req.session.user.userid]
        );
        if (result.affectedRows === 0) {
            return res.status(404).send('게시글을 찾을 수 없습니다.');
        }

        const context = getListContext(req);
        return res.redirect(getListUrl(context.page, context.q, context.sort, context.fromLiked));
    } catch(err) {
        console.error(`${id}번 게시글 삭제 오류:`, err);
        return res.status(500).send('게시글 삭제 중 오류가 발생했습니다.');
    }
});

module.exports = router;
