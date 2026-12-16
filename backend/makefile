.PHONY: deploy

deploy:
	git pull origin main
	npm install
	npm run build
	pm2 startOrRestart pm2.config.cjs

db-push:
	npm run db:push

studio:
	npm run db:studio