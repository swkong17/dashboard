// express mmodule 불러오기
const express = require('express');
// 라우터 생성
const router = express.Router();
// 라우터 설정
router.route('/write')
.get((req,res) => {
    res.render('write');
})
.post(async(req,res) => {
     // post data 가져오기
     const {userid, title, content} = req.body;
     if ( !userid || !title || !content ) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
     }

     // mysql 연결 불러오기
     let dbConn = require('../db/dbconnect');
     //  글 쓰기
     try {
        let sql = `INSERT INTO board (userid, title, content) VALUES (?, ?, ?)`;
        await dbConn.execute(sql, [userid, title, content]);
        console.log('게시글 등록 성공');
        return res.render('write_res', {error: false});
     } catch(err) {
        console.error('쿼리 실행 오류:', err);
        return res.status(400).send('쿼리 실행 오류');
     }
});

//리스트 페이지
router.route('/list{/*page}')
.get(async(req,res) => {
   let requestedPage = Number(req.params.page ?? 0);
   let page = Number.isSafeInteger(requestedPage) && requestedPage >= 0 ? requestedPage : 0;
   //db
   let dbConn = require('../db/dbconnect');
   // 전체 글수 확인
   let totalCount = 0; //전체글수
   let pagecount = 5; //페이지당 글수
   let totalPage = 0; //전체 페이지수
   let offset = 0; //시작 글번호
   try {
      let sql = `SELECT COUNT(*) AS cnt FROM board`; //전체 글수 확인
      let [result] = await dbConn.query(sql);
      totalCount = result[0].cnt;
      totalPage = Math.ceil(totalCount / pagecount);
      if (totalPage > 0) {
         if (page >= totalPage) page = totalPage - 1;
         offset = page * pagecount;
      } else {
         page = 0;
      }
   } catch(err) {
      console.error(' 전체글 개수 확인 오류:', err);
      return res.status(400).send('게시판 목록 조회 오류');
   }
   //해당 페이지 글 불러오기
   try {
      let sql = `SELECT id, userid, title, DATE_FORMAT(regdate, '%Y-%m-%d %H:%i:%s') AS regdate, viewcount FROM board ORDER BY id DESC LIMIT ${offset}, ${pagecount}`;
      let [rows] = await dbConn.query(sql);
      return res.render('list', {rows: rows, page: page, totalPage: totalPage});
   } catch(err) {
      console.error(`${page} 페이지 글 불러오기 오류:`, err);
      return res.status(400).send('게시판 목록 조회 오류');
   }
});

//글 보기
router.route('/view/:id')
.get(async(req,res) => {
   //글 번호 파리미터 받기
   let id = Number(req.params.id);
   if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).send('올바르지 않은 게시글 번호입니다.');
   }
   //db 연결
   let dbConn = require('../db/dbconnect');

   function nl2br(str) {
      if (typeof str !== 'string') return '';
      return str
         .replace(/&/g, '&amp;')
         .replace(/</g, '&lt;')
         .replace(/>/g, '&gt;')
         .replace(/"/g, '&quot;')
         .replace(/'/g, '&#039;')
         .replace(/\r?\n/g, '<br>');
   }

   try {
      //해당 글 불러오기
      await dbConn.execute('UPDATE board SET viewcount = viewcount + 1 WHERE id = ?', [id]);
      let sql = `SELECT id, userid, title, content, DATE_FORMAT(regdate, '%Y-%m-%d %H:%i:%s') AS regdate, viewcount
                 FROM board WHERE id = ?`;
      let [rows] = await dbConn.query(sql, [id]);
      if (rows.length ===0) {
         return res.status(404).send('게시글을 찾을 수 없습니다.');
      }
      rows[0].content = nl2br(rows[0].content);
      return res.render('view', {row: rows[0]});

   } catch(err) {
      console.error(`${id}번 게시글 조회 오류:`, err);
      return res.status(400).send('게시판 조회 오류');
   }
});


//글수정
router.route('/edit/:id')
.get(async(req,res) => {
 let id = req.params.id;

 //글조회
 //db 연결
 let dbConn = require('../db/dbconnect');
 try {
    let sql = `select * from board where id = ?`;
    let [rows] = await dbConn.query(sql, [id]);
    if (rows.length === 0) {
       return res.status(404).send('게시글을 찾을 수 없습니다.');
    }
    return res.render('edit', {row: rows[0]});
 } catch(err) {
    console.error(`${id}번 글 조회 오류:`, err);
    return res.status(400).send('글 조회 오류');
 }
})

.post(async(req,res) => {
    let id = req.params.id;
    //post data 가져오기
    const {userid, title, content} = req.body;
    if (!userid || !title || !content) {
       return res.status(400).send('필수값이 입력되지 않았습니다.');
    }
    //db 연결
    let dbConn = require('../db/dbconnect');

    //글수정 쿼리
    try {
       let sql = `UPDATE board SET title = ?, content = ? WHERE id = ? AND userid = ?`;
       let [rows] = await dbConn.query(sql, [title, content, id, userid]);
       return res.render(`edit_res`, {error: false});
    } catch(err) {
       console.error(`update 쿼리오류:`, err);
       return res.render(`edit_res`, {error: true});
    }
});

//글 삭제
router.route('/delete/:id')
.get(async(req,res) => {
   const id = Number(req.params.id);
   if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).send('올바르지 않은 게시글 번호입니다.');
   }

   const dbConn = require('../db/dbconnect');
   try {
      const sql = 'SELECT id FROM board WHERE id = ?';
      const [rows] = await dbConn.query(sql, [id]);
      if (rows.length === 0) {
         return res.status(404).send('게시글을 찾을 수 없습니다.');
      }
      return res.render('delete', {id});
   } catch(err) {
      console.error(`${id}번 게시글 삭제 확인 오류:`, err);
      return res.status(400).send('게시글 조회 오류');
   }
})

.post(async(req,res) => {
   const id = Number(req.params.id);
   if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).send('올바르지 않은 게시글 번호입니다.');
   }
   //db 연결
   const dbConn = require('../db/dbconnect');
   //글삭제 쿼리
   try {
      const sql = `DELETE FROM board WHERE id = ?`;
      const [result] = await dbConn.execute(sql, [id]);
      if (result.affectedRows === 0) {
         return res.render('delete_res', {error: true});
      }
      return res.render('delete_res', {error: false});
   } catch(err) {
      console.error(`delete 쿼리오류:`, err);
      return res.render(`delete_res`, {error: true});
   }
});

//모듈 내보내기
module.exports = router;