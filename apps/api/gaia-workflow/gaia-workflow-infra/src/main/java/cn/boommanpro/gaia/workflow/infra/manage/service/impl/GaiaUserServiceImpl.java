package cn.boommanpro.gaia.workflow.infra.manage.service.impl;

import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaUser;
import cn.boommanpro.gaia.workflow.infra.manage.mapper.GaiaUserMapper;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaUserService;
import com.baomidou.mybatisplus.extension.service.impl.ServiceImpl;
import org.springframework.stereotype.Service;

@Service
public class GaiaUserServiceImpl extends ServiceImpl<GaiaUserMapper, GaiaUser> implements GaiaUserService {
}
