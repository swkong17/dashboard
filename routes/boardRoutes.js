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
module.exports = router;