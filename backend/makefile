.PHONY: deploy

deploy:
	git pull origin main
	npm install
	npm run build
	pm2 restart pm2.config.js

db-push:
	npm run db:push

studio:
	npm run db:studio