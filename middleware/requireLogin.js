module.exports = (req, res, next) => {
    if (!req.session.user || !req.session.user.userid) {
        if (req.get('Accept')?.includes('application/json')) {
            return res.status(401).json({
                error: 'login_required',
                redirect: '/users/login'
            });
        }
        return res.redirect('/users/login');
    }

    return next();
};
