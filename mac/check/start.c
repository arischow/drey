// macOS runs this when it loads the helper into the app, before the app itself starts. Swift has no way to ask for that.
extern void dreyCheck(void);
__attribute__((constructor)) static void start(void) { dreyCheck(); }
