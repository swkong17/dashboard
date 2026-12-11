

// express mmodule 불러오기
const express = require('express');
const crypto = require('crypto');
// 라우터 생성
const router = express.Router();

function hashPassword(password) {
    const firstHash = crypto.createHash('sha1').update(password).digest();
    return `*${crypto.createHash('sha1').update(firstHash).digest('hex').toUpperCase()}`;
}

function getMissingDatabaseSettings() {
    return ['DBHOST', 'DBUSER', 'DBPASSWD', 'DBDATABASE']
        .filter(key => !process.env[key]);
}

function databaseErrorMessage(err) {
    const messages = {
        ECONNREFUSED: 'DBHOST와 MySQL 서버 실행 상태를 확인해 주세요.',
        ENOTFOUND: 'DBHOST 값이 올바른지 확인해 주세요.',
        ER_ACCESS_DENIED_ERROR: 'DBUSER와 DBPASSWD 값을 확인해 주세요.',
        ER_BAD_DB_ERROR: 'DBDATABASE 값과 해당 데이터베이스 존재 여부를 확인해 주세요.',
        ER_NO_SUCH_TABLE: '데이터베이스에 필요한 user 테이블이 있는지 확인해 주세요.',
        ER_BAD_FIELD_ERROR: 'user 테이블 컬럼명이 기존 프로젝트와 일치하는지 확인해 주세요.'
    };
    const detail = messages[err.code] || '서버 로그에서 DB 오류 내용을 확인해 주세요.';
    return `회원가입 DB 오류 (${err.code || 'UNKNOWN'}): ${detail}`;
}

// 라우터 설정
router.route('/reg')
.get((req,res) => {
    res.render('register');
})
.post(async(req,res) => {
     // post data 가져오기
     const {userid, passwd, name, email} = req.body;
     if (![userid, passwd, name, email].every(value => typeof value === 'string' && value.trim())) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
     }
     if (!/^[0-9]{4}$/.test(passwd)) {
        return res.status(400).render('register_res', {
            error: true,
            msg: '비밀번호는 숫자 4자리로 입력해 주세요.'
        });
     }
     const missingSettings = getMissingDatabaseSettings();
     if (missingSettings.length > 0) {
        console.error(`DB 설정 누락: ${missingSettings.join(', ')}`);
        return res.status(503).send(
            `데이터베이스 설정이 누락되었습니다: ${missingSettings.join(', ')}. .env 파일을 확인해 주세요.`
        );
     }

     // mysql 연결 불러오기
     let dbConn = require('../db/dbconnect');
     // 사용자 존재 여부 조회
     try {
        let [rows] = await dbConn.execute('SELECT userid FROM user WHERE userid = ?', [userid]);
        
        if( rows.length > 0 ) {
            console.error('중복 아이디');
            return res.render('register_res', {error: true, msg: '이미 사용중인 아이디 입니다.'});
        }
     } catch(err) {
        console.error('회원가입 아이디 조회 DB 오류:', err);
        return res.status(500).send(databaseErrorMessage(err));
     }

     // 사용자 추가
     try {
        const sql = 'INSERT INTO user (userid, passwd, name, email, regdate) VALUES (?, ?, ?, ?, NOW())';
        await dbConn.execute(sql, [userid, hashPassword(passwd), name, email]);
        console.log('사용자 등록 성공');
        return res.render('register_res', {error: false, name: name});
     } catch(err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).render('register_res', {
                error: true,
                msg: '이미 사용 중인 아이디입니다.'
            });
        }
        console.error('회원가입 저장 DB 오류:', err);
        return res.status(500).send(databaseErrorMessage(err));
     }
});
router.route('/login')
.get((req,res) => {
    res.render('login', {error: false, msg: ''});
})
.post(async(req,res) => {
    const {userid, passwd} = req.body;
    if (![userid, passwd].every(value => typeof value === 'string' && value.trim())) {
        return res.status(400).send('필수값이 입력되지 않았습니다.');
     }
     const missingSettings = getMissingDatabaseSettings();
     if (missingSettings.length > 0) {
        console.error(`DB 설정 누락: ${missingSettings.join(', ')}`);
        return res.status(503).send(
            `데이터베이스 설정이 누락되었습니다: ${missingSettings.join(', ')}. .env 파일을 확인해 주세요.`
        );
     }

     // mysql 연결 불러오기
     let dbConn = require('../db/dbconnect');
     // 사용자 존재 여부 조회
     try {
        const sql = 'SELECT userid, name FROM user WHERE userid = ? AND passwd = ?';
        let [rows] = await dbConn.execute(sql, [userid, hashPassword(passwd)]);
        
        if( rows.length > 0 ) {
            console.log('로그인 성공');
            return req.session.regenerate(err => {
                if (err) {
                    console.error('세션 재생성 오류:', err);
                    return res.status(500).send('로그인 처리 중 오류가 발생했습니다.');
                }
                req.session.user = {userid: rows[0].userid, name: rows[0].name};
                return req.session.save(saveError => {
                    if (saveError) {
                        console.error('세션 저장 오류:', saveError);
                        return res.status(500).send('로그인 처리 중 오류가 발생했습니다.');
                    }
                    return res.redirect('/board/list');
                });
            });
        } else {
            console.error('로그인 실패');
            return res.status(401).render('login', {error: true, msg: '아이디 또는 비밀번호가 일치하지 않습니다.'});
        }
     } catch(err) {
        console.error('로그인 DB 오류:', err);
        return res.status(500).send(databaseErrorMessage(err));
     }
});
router.route('/info')
.get((req,res) => {
   //세션 확인
   const {userid, name} = req.session.user || {};
   if(!userid || !name) {
      return res.redirect('/users/login');
   }
   return res.status(200).send(`사용자 정보: ${userid}, ${name}`);
});

router.post('/logout', (req, res, next) => {
   req.session.destroy(err => {
      if (err) return next(err);
      res.clearCookie('connect.sid');
      return res.redirect('/users/login');
   });
});
module.exports = router;